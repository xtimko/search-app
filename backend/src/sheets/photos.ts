import { prisma } from '../db'
import { build, dropIndex } from './catalog'
import { keyOf } from './parse'
import { storePhoto } from './sync'

// Недостающие фото. С магазином есть договорённость на фото; берём бережно:
// только открытая для роботов карта сайта и страницы товаров, по одной в
// секунду, каждую модель один раз. Фото принимаем, лишь если артикул на странице
// совпал с нашим: похожее название — это часто другая расцветка.
const SITE = 'https://wayoff.ru/sitemap.xml'
const ENOUGH = 300 // исходник уже такой ширины — фото не ищем
const RETRY_DAYS = 30
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function text(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(25_000) })
  return res.ok ? res.text() : ''
}

async function productPages(): Promise<string[]> {
  const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim())
  const maps = locs(await text(SITE)).filter((u) => /sitemap-products/.test(u) && new URL(u).host === new URL(SITE).host)
  const out: string[] = []
  for (const map of maps) out.push(...locs(await text(map).catch(() => '')))
  return out
}

const slug = (u: string) => u.replace(/\/$/, '').split('/').pop()!.toLowerCase()

// Кандидаты: артикул в адресе, иначе — самые похожие названия.
function candidates(key: string, name: string, pages: { url: string; key: string; words: Set<string> }[]): string[] {
  const exact = pages.filter((p) => p.key.includes(key)).slice(0, 2)
  if (exact.length) return exact.map((p) => p.url)
  const words = new Set(name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
  if (words.size < 2) return []
  const top: { url: string; s: number }[] = []
  for (const p of pages) {
    let both = 0
    for (const w of words) if (p.words.has(w)) both++
    const s = both / (words.size + p.words.size - both)
    if (s >= 0.45) top.push({ url: p.url, s })
  }
  return top.sort((a, b) => b.s - a.s).slice(0, 3).map((t) => t.url)
}

let running = false

export async function findMissingPhotos(): Promise<{ checked: number; found: number }> {
  if (running) return { checked: 0, found: 0 }
  running = true
  let found = 0
  let checked = 0
  try {
    const since = new Date(Date.now() - RETRY_DAYS * 86_400_000)
    const tried = new Set((await prisma.sheetProduct.findMany({ where: { photoTriedAt: { gt: since } }, select: { key: true } })).map((p) => p.key))
    const todo = (await build()).products.filter((p) => p.sku && p.k.length >= 6 && p.ps < ENOUGH && !tried.has(p.k))
    if (!todo.length) return { checked, found }
    const pages = (await productPages()).map((url) => ({ url, key: keyOf(slug(url)), words: new Set(slug(url).split('-')) }))
    if (!pages.length) return { checked, found }
    for (const p of todo) {
      checked++
      for (const url of candidates(p.k, p.n, pages)) {
        const started = Date.now()
        const html = await text(url).catch(() => '')
        const skus = [...html.matchAll(/"(?:sku|mpn)"\s*:\s*"([^"]+)"/g)].map((m) => keyOf(m[1]))
        const same = skus.includes(p.k)
        const image = html.match(/property="og:image"\s+content="([^"]+)"/)?.[1]
        let ok = false
        if (same && image && new URL(image, url).host === new URL(url).host) {
          const res = await fetch(new URL(image, url), { signal: AbortSignal.timeout(20_000) }).catch(() => null)
          if (res?.ok) ok = (await storePhoto(p.k, Buffer.from(await res.arrayBuffer()), p.ps).catch(() => 0)) > 0
        }
        await pause(Math.max(0, 1000 - (Date.now() - started)))
        if (ok) { found++; break }
      }
      await prisma.sheetProduct.upsert({ where: { key: p.k }, create: { key: p.k, photoTriedAt: new Date() }, update: { photoTriedAt: new Date() } })
      if (checked % 25 === 0) dropIndex()
    }
  } finally {
    running = false
    if (found) dropIndex()
  }
  return { checked, found }
}
