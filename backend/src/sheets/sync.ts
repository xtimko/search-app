import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { createWriteStream, mkdirSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import sharp from 'sharp'
import type { SheetSource } from '@prisma/client'
import { prisma } from '../db'
import { UPLOAD_DIR } from '../routes/upload'
import { Workbook } from './xlsx'
import { parseSheet, type ParsedItem, type PhotoRef } from './parse'
import { dropIndex } from './catalog'
import { findMissingPhotos } from './photos'

// Синхронизация таблиц. Дёшево: сначала сверяем отпечаток лёгкой CSV-выгрузки и
// качаем тяжёлый .xlsx с фото, только если содержимое действительно изменилось.

export interface Tab { gid: string; name: string }
const MAX_XLSX = 200 * 1024 * 1024
const PHOTO_DIR = path.join(UPLOAD_DIR, 'sheets')
const GOOD_PHOTO = 400 // шире — лучшего не ищем
// Фото по ссылке из ячейки берём только с известных картиночных хостов.
const PHOTO_HOSTS = /^https:\/\/([\w-]+\.)*(tildacdn\.com|googleusercontent\.com|userapi\.com|imgur\.com|ibb\.co|postimg\.cc)\//i

const base = (id: string) => `https://docs.google.com/spreadsheets/d/${id}`

export function parseLink(link: string): { sheetId: string; gid: string | null } | null {
  const id = link.match(/docs\.google\.com\/spreadsheets\/d\/([\w-]{20,})/)?.[1]
  return id ? { sheetId: id, gid: link.match(/[#&?]gid=(\d+)/)?.[1] ?? null } : null
}

async function get(url: string, ms = 60_000): Promise<Response> {
  const res = await fetch(url, { signal: AbortSignal.timeout(ms), redirect: 'follow' })
  if (res.status === 401 || res.status === 403 || /accounts\.google\.com/.test(res.url)) throw new Error('нет доступа: попроси открыть таблицу по ссылке')
  if (res.status === 404) throw new Error('таблица удалена или ссылка неверная')
  if (!res.ok) throw new Error(`Google ответил ошибкой ${res.status}`)
  return res
}

// Название таблицы и список вкладок.
export async function inspect(sheetId: string): Promise<{ title: string; tabs: Tab[] }> {
  const html = await (await get(`${base(sheetId)}/htmlview`)).text()
  const unescape = (s: string) => s.replace(/\\x([0-9a-f]{2})|\\u([0-9a-f]{4})/gi, (_, a, b) => String.fromCharCode(parseInt(a ?? b, 16))).replace(/\\(.)/g, '$1')
  const tabs = [...html.matchAll(/items\.push\(\{name: "((?:[^"\\]|\\.)*)".*?gid: "(\d+)"/g)].map((m) => ({ name: unescape(m[1]), gid: m[2] }))
  const title = (html.match(/<title>([^<]*)/)?.[1] ?? 'Таблица').replace(/ - Google.*$/, '').trim()
  if (!tabs.length) throw new Error('не удалось прочитать вкладки таблицы')
  return { title, tabs }
}

async function fingerprint(sheetId: string, tabs: Tab[]): Promise<string> {
  const h = crypto.createHash('sha1')
  for (const t of tabs) h.update(await (await get(`${base(sheetId)}/export?format=csv&gid=${t.gid}`)).text())
  return h.digest('hex')
}

export async function withWorkbook<T>(sheetId: string, fn: (wb: Workbook) => Promise<T>): Promise<T> {
  const file = path.join(os.tmpdir(), `sheet-${crypto.randomUUID()}.xlsx`)
  try {
    const res = await get(`${base(sheetId)}/export?format=xlsx`, 300_000)
    let size = 0
    const limit = new Transform({
      transform(chunk: Buffer, _enc, cb) { size += chunk.length; cb(size > MAX_XLSX ? new Error('таблица больше 200 МБ') : null, chunk) },
    })
    await pipeline(Readable.fromWeb(res.body as never), limit, createWriteStream(file))
    const wb = await Workbook.open(file)
    try { return await fn(wb) } finally { wb.close() }
  } finally {
    await rm(file, { force: true })
  }
}

// Какие вкладки брать у новой таблицы: со стоком, но не с внутренним учётом.
export async function pickTabs(wb: Workbook, tabs: Tab[], linked: string | null): Promise<Tab[]> {
  const good: Tab[] = []
  for (const sheet of await wb.sheets(tabs.map((t) => t.name))) {
    const tab = tabs.find((t) => t.name.trim() === sheet.name.trim())
    const p = parseSheet(sheet)
    if (tab && p.items.length && !p.ledger && !/брак|архив|бухг|долг|найд|вопрос/i.test(sheet.name)) good.push(tab)
  }
  const main = tabs.find((t) => t.gid === linked)
  if (main && !good.includes(main) && !good.length) good.push(main)
  return good
}

export async function syncSource(source: SheetSource, opts: { force?: boolean; wb?: Workbook } = {}): Promise<void> {
  const tabs = source.tabs as unknown as Tab[]
  try {
    if (!tabs.length) throw new Error('не выбрана ни одна вкладка')
    const hash = await fingerprint(source.sheetId, tabs)
    if (!opts.force && hash === source.hash && !source.error) {
      await prisma.sheetSource.update({ where: { id: source.id }, data: { checkedAt: new Date() } })
      return dropIndex()
    }
    const run = async (wb: Workbook) => {
      const items: ParsedItem[] = []
      const photos: PhotoRef[] = []
      for (const sheet of await wb.sheets(tabs.map((t) => t.name))) {
        const p = parseSheet(sheet, source.skip)
        items.push(...p.items)
        photos.push(...p.photos)
      }
      // Пустой результат — скорее поломка таблицы, чем распродажа: старое не трогаем.
      if (!items.length) throw new Error('не нашёл в таблице товаров: проверь вкладки и заголовки колонок')
      await savePhotos(wb, photos)
      await saveItems(source.id, items)
    }
    await (opts.wb ? run(opts.wb) : withWorkbook(source.sheetId, run))
    const now = new Date()
    await prisma.sheetSource.update({
      where: { id: source.id },
      data: { hash, checkedAt: now, error: null, ...(source.hash && hash !== source.hash ? { changedAt: now } : {}) },
    })
  } catch (e) {
    const message = e instanceof Error ? (e.name === 'TimeoutError' ? 'Google долго не отвечает' : e.message) : String(e)
    await prisma.sheetSource.updateMany({ where: { id: source.id }, data: { error: message.slice(0, 200) } })
  }
  dropIndex()
}

const rowId = (i: { key: string; size: string }) => `${i.key}|${i.size}`

async function saveItems(sourceId: number, items: ParsedItem[]) {
  const old = await prisma.sheetItem.findMany({ where: { sourceId }, select: { key: true, size: true, createdAt: true } })
  const seen = new Map(old.map((o) => [rowId(o), o.createdAt])) // дата появления переживает обновление
  await prisma.$transaction([
    prisma.sheetItem.deleteMany({ where: { sourceId } }),
    prisma.sheetItem.createMany({ data: items.map((i) => ({ ...i, sourceId, createdAt: seen.get(rowId(i)) ?? new Date() })) }),
  ])
}

async function savePhotos(wb: Workbook, refs: PhotoRef[]) {
  const have = new Map((await prisma.sheetProduct.findMany({ select: { key: true, photoSize: true } })).map((p) => [p.key, p.photoSize]))
  const done = new Set<string>()
  // Сначала надёжно привязанные фото, «свисающие» — только если других нет.
  for (const ref of [...refs].sort((a, b) => Number(a.loose) - Number(b.loose))) {
    const known = have.get(ref.key) ?? 0
    if (done.has(ref.key) || known >= GOOD_PHOTO || (ref.loose && known > 0)) continue
    done.add(ref.key)
    try {
      const buf = ref.media ? await wb.read(ref.media) : await download(ref.url!)
      if (!buf) continue
      const width = await storePhoto(ref.key, buf, known)
      if (width) have.set(ref.key, width)
    } catch { /* битое фото не должно мешать загрузке стока */ }
  }
}

// Сохраняет фото, если оно крупнее имеющегося. Возвращает ширину или 0.
export async function storePhoto(key: string, buf: Buffer, known: number): Promise<number> {
  mkdirSync(PHOTO_DIR, { recursive: true })
  const img = sharp(buf).rotate().flatten({ background: '#fff' })
  // Обрезаем пустые поля, чтобы пары в сетке были одного масштаба.
  const trimmed = await img.clone().trim({ threshold: 12 }).toBuffer({ resolveWithObject: true }).catch(() => img.toBuffer({ resolveWithObject: true }))
  const width = Math.max(trimmed.info.width, trimmed.info.height)
  if (width <= known) return 0
  // Почти белую подложку доводим до белой, иначе в сетке видны серые прямоугольники.
  const { data: px, info } = await sharp(trimmed.data).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const corner = (x: number, y: number) => { const i = (y * info.width + x) * info.channels; return [px[i], px[i + 1] ?? px[i], px[i + 2] ?? px[i]] }
  const corners = [corner(0, 0), corner(info.width - 1, 0), corner(0, info.height - 1), corner(info.width - 1, info.height - 1)]
  const bg = [0, 1, 2].map((c) => Math.min(...corners.map((p) => p[c])))
  const clean = sharp(trimmed.data).removeAlpha()
  if (info.channels === 3 && Math.min(...bg) >= 222) clean.linear(bg.map((v) => 255 / v), [0, 0, 0])
  const webp = await clean.resize(720, 720, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer()
  const name = `${crypto.createHash('sha1').update(webp).digest('hex').slice(0, 20)}.webp`
  await writeFile(path.join(PHOTO_DIR, name), webp)
  const data = { photo: `/uploads/sheets/${name}`, photoSize: width }
  await prisma.sheetProduct.upsert({ where: { key }, create: { key, ...data }, update: data })
  return width
}

async function download(url: string): Promise<Buffer | null> {
  if (!PHOTO_HOSTS.test(url)) return null
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: 'error' })
  if (!res.ok || Number(res.headers.get('content-length') ?? 0) > 20 * 1024 * 1024) return null
  return Buffer.from(await res.arrayBuffer())
}

// Очередь: таблицы обрабатываются по одной, чтобы не занимать память и канал.
export const busy = new Set<number>()
let tail: Promise<unknown> = Promise.resolve()

export function enqueue(id: number, force = false) {
  if (busy.has(id)) return
  busy.add(id)
  tail = tail.then(async () => {
    const source = await prisma.sheetSource.findUnique({ where: { id } })
    if (source) await syncSource(source, { force })
  }).catch(() => {}).finally(() => {
    busy.delete(id)
    if (!busy.size) void findMissingPhotos().catch(() => {}) // очередь пуста — доискать фото новым моделям
  })
}

const EVERY = 3 * 60 * 60 * 1000

export function startSchedule(): () => void {
  const tick = async () => {
    for (const s of await prisma.sheetSource.findMany({ where: { inStock: true }, select: { id: true } })) enqueue(s.id)
  }
  const run = () => void tick().catch(() => {})
  const first = setTimeout(run, 2 * 60 * 1000)
  const timer = setInterval(run, EVERY)
  return () => { clearTimeout(first); clearInterval(timer) }
}
