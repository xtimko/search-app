import crypto from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { prisma } from '../db'
import { brandOf, cleanName, genderOf, isFootwear, lineOf } from './names'

// Весь каталог — один компактный JSON (десятки КБ в gzip). Поиск и фильтры
// работают в браузере: отклик мгновенный, а сервер на запросы не тратится.

export interface Offer {
  s: number // id таблицы
  z: string // размер, как показывать
  e: number | null // EU для фильтра
  a?: 1 // EU пересчитан из US
  p: number | null
  m?: 1 // рыночная цена, а не цена продажи
  q: number
  n?: string
  t: number // когда появилось (дни от эпохи)
}
export interface Deal { o: number; pct: number; why: 'retail' | 'others' | 'market' | 'line'; ref: number; line?: string }
export interface Product { k: string; n: string; b: string | null; c: 'shoes' | 'other'; g: string | null; sku: string | null; w: string; p: string | null; ps: number; r: number | null; o: Offer[]; d?: Deal }

let cache: { body: Buffer; etag: string } | null = null
let building: Promise<{ body: Buffer; etag: string }> | null = null
let version = 0
export function dropIndex() { cache = null; building = null; version++ }

export async function getIndex() {
  if (cache) return cache
  const v = version
  building ??= build().then((data) => {
    const json = JSON.stringify(data)
    const out = { body: gzipSync(json, { level: 9 }), etag: `"${crypto.createHash('sha1').update(json).digest('hex').slice(0, 16)}"` }
    if (v === version) cache = out
    return out
  }).finally(() => { building = null })
  return building
}

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : Math.round((s[s.length / 2 - 1] + s[s.length / 2]) / 2) }

export async function build() {
  const [sources, items, extra] = await Promise.all([
    prisma.sheetSource.findMany({ orderBy: { id: 'asc' } }),
    prisma.sheetItem.findMany({ orderBy: { id: 'asc' } }),
    prisma.sheetProduct.findMany(),
  ])
  const byId = new Map(sources.map((s) => [s.id, s]))
  const info = new Map(extra.map((e) => [e.key, e]))
  const groups = new Map<string, typeof items>()
  for (const i of items) groups.set(i.key, [...(groups.get(i.key) ?? []), i])

  // Лучшее название по артикулу: справочник → подробное → короткое.
  const best = new Map<string, string>()
  for (const [key, g] of groups) {
    let top = -1
    for (const i of g) {
      if (!i.name) continue
      const n = cleanName(i.name, i.section)
      const score = (byId.get(i.sourceId)!.inStock ? 0 : 3) + (/"/.test(i.name) ? 2 : 0) + (brandOf(n) ? 2 : 0) + (/[а-я]/i.test(n) ? 0 : 1) + (i.section ? 0 : 1) + (i.name === i.name.toUpperCase() ? 0 : 1) + Math.min(n.split(' ').length, 7) / 10
      if (score > top) { top = score; best.set(key, n) }
    }
  }
  // Нет названия нигде — берём модель у соседней расцветки: начало артикула до дефиса это модель.
  const family = new Map<string, string[]>()
  const style = (sku: string | null) => sku?.match(/^([A-Z]{0,3}\d{4,}|[A-Z]{2}\d{4})[- ]?(?=\w*$)/i)?.[1].toUpperCase().slice(0, 7) ?? null
  for (const [key, g] of groups) {
    const st = style(g.find((i) => i.sku)?.sku ?? null)
    if (st && best.has(key)) family.set(st, [...(family.get(st) ?? []), best.get(key)!])
  }
  const commonStart = (names: string[]) => {
    const w = names.map((n) => n.split(' '))
    let i = 0
    while (w[0][i] && w.every((x) => x[i]?.toLowerCase() === w[0][i].toLowerCase())) i++
    return w[0].slice(0, i).join(' ')
  }

  const products: Product[] = []
  for (const [key, g] of groups) {
    const stock = g.filter((i) => byId.get(i.sourceId)!.inStock)
    if (!stock.length) continue
    const sku = g.find((i) => i.sku)?.sku ?? null
    const fam = family.get(style(sku) ?? '')
    let name = best.get(key) ?? (fam ? commonStart(fam) : '')
    if (!brandOf(name) && fam) { const f = commonStart(fam); if (brandOf(f)) name = `${f} ${name}`.trim() }
    const gender = g.map((i) => i.gender ?? genderOf(i.name ?? '')).find(Boolean) ?? null
    // Одинаковые строки одного поставщика — это количество, а не разные предложения.
    const offers = new Map<string, Offer>()
    for (const i of stock) {
      const id = [i.sourceId, i.size, i.price, i.note].join('|')
      const o = offers.get(id)
      if (o) { o.q += i.qty; continue }
      offers.set(id, { s: i.sourceId, z: i.size, e: i.eu, ...(i.approx ? { a: 1 as const } : {}), p: i.price, ...(i.market ? { m: 1 as const } : {}), q: i.qty, ...(i.note ? { n: i.note } : {}), t: Math.floor(i.createdAt.getTime() / 86_400_000) })
    }
    const o = [...offers.values()].sort((a, b) => (a.e ?? 99) - (b.e ?? 99) || a.z.localeCompare(b.z) || (a.p ?? 1e9) - (b.p ?? 1e9))
    const x = info.get(key)
    products.push({
      k: key, n: name || 'Без названия', b: brandOf(name), c: isFootwear(brandOf(name), name, o.find((i) => i.e !== null)?.e ?? null) ? 'shoes' : 'other', g: gender, sku,
      // Все варианты написания у поставщиков — чтобы находилось под любым.
      w: [...new Set(g.flatMap((i) => `${i.name ?? ''} ${i.section ?? ''}`.toLowerCase().split(/[^\p{L}\p{N}]+/u)))].filter((w) => w && !name.toLowerCase().includes(w)).join(' '),
      p: x?.photo ?? null, ps: x?.photoSize ?? 0, r: x?.retail ?? null, o,
    })
  }
  findDeals(products)
  return {
    sources: sources.filter((s) => s.inStock).map((s) => ({ id: s.id, name: s.name, contact: s.contact, url: `https://docs.google.com/spreadsheets/d/${s.sheetId}/edit#gid=${(s.tabs as unknown as { gid: string }[])[0]?.gid ?? 0}`, checkedAt: s.checkedAt, changedAt: s.changedAt })),
    products,
  }
}

// Выгодное. Три честных ориентира, от сильного к слабому:
// ритейл (если владелец его указал) → та же пара у других → обычная цена линейки.
function findDeals(products: Product[]) {
  const lines = new Map<string, number[]>()
  const cheapest = (p: Product) => Math.min(...p.o.filter((o) => o.p && !o.n).map((o) => o.p!))
  for (const p of products) {
    const line = p.g === 'K' ? null : lineOf(p.n)
    const min = cheapest(p)
    if (line && Number.isFinite(min)) lines.set(line, [...(lines.get(line) ?? []), min])
  }
  for (const p of products) {
    let top: Deal | undefined
    const line = p.g === 'K' ? null : lineOf(p.n)
    const peers = line ? lines.get(line)! : []
    p.o.forEach((o, i) => {
      if (!o.p || o.m || o.n === 'есть дефект') return
      const others = p.o.filter((x) => x.s !== o.s && x.p && x.n !== 'есть дефект')
      const same = others.filter((x) => x.e === o.e && x.z === o.z)
      const refs: [Deal['why'], number, number][] = [] // чем сравниваем, ориентир, порог скидки
      if (p.r) refs.push(['retail', p.r, 0.15])
      if (others.length) {
        const ref = (same.length ? same : others).reduce((a, b) => (b.p! < a.p! ? b : a))
        refs.push([ref.m ? 'market' : 'others', ref.p!, 0.12])
      }
      if (!others.length && peers && peers.length >= 5) refs.push(['line', median(peers), 0.35])
      for (const [why, ref, min] of refs) {
        const pct = 1 - o.p / ref
        if (pct >= min) {
          const deal: Deal = { o: i, pct: Math.round(pct * 100), why, ref, ...(why === 'line' ? { line: line! } : {}) }
          if (!top || rank(deal) > rank(top)) top = deal
          break
        }
      }
    })
    if (top) p.d = top
  }
}
const rank = (d: Deal) => d.pct + (d.why === 'line' ? 0 : 100)
