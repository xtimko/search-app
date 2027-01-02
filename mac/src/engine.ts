import { assemble, type ExtraRow, type ItemRow } from '../../backend/src/sheets/assemble'
import { keyOf, parseSheet, type ParsedItem, type PhotoRef } from '../../backend/src/sheets/parse'
import { base, brandPhotos, candidates, contactUrl, ENOUGH, locs, pageOf, pagePhoto, parseLink, parseTabs, PHOTO_HOSTS, pickTabs, RETRY_DAYS, SITEMAP, type Tab } from '../../backend/src/sheets/shared'
import { parseCsv } from '../../backend/src/sheets/csv'
import { Workbook, type Sheet, type Zip } from '../../backend/src/sheets/xlsx'

// Движок приложения для Mac и айфона. Отвечает на те же адреса /api/sklad*, что и сервер,
// но данные держит в одном файле на компьютере. Сеть, распаковку и фото даёт
// оболочка на Swift (объект host).

interface Reply { status: number; url: string; text: string }
interface Stored { photo: string; width: number }
declare const host: {
  light?: boolean // телефон: таблицы читаем в CSV, фото не ищем
  http(url: string, ms: number): Promise<Reply>
  openBook(url: string): Promise<{ status: number; url: string; id: number }>
  bookText(id: number, name: string): Promise<string>
  bookPhoto(id: number, name: string, known: number): Promise<Stored | null>
  webPhoto(url: string, known: number, follow: boolean): Promise<Stored | null>
  closeBook(id: number): void
  sha1(text: string): string
  sleep(ms: number): Promise<void>
  load(): string
  save(text: string): void
  changed(): void
}

interface Source { id: number; name: string; contact: string | null; sheetId: string; tabs: Tab[]; inStock: boolean; skip: string[]; fix?: Record<string, string>; place?: string | null; hash: string | null; checkedAt: Date | null; changedAt: Date | null; error: string | null }
interface Extra extends ExtraRow { photoTriedAt: number | null }
interface Store { next: number; sources: Source[]; items: ItemRow[]; products: Record<string, Extra> }

const date = (v: unknown) => (v ? new Date(v as string) : null)
const db: Store = (() => {
  const raw = host.load()
  const d = raw ? (JSON.parse(raw) as Store) : { next: 1, sources: [], items: [], products: {} }
  for (const s of d.sources) { s.checkedAt = date(s.checkedAt); s.changedAt = date(s.changedAt) }
  for (const i of d.items) i.createdAt = date(i.createdAt)!
  return d
})()

let index: string | null = null
const save = () => { index = null; host.save(JSON.stringify(db)) }
const catalog = () => assemble(db.sources, db.items, Object.values(db.products))
const extra = (key: string): Extra => (db.products[key] ??= { key, photo: null, photoSize: 0, retail: null, photoTriedAt: null })
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

// --- Google Таблицы
function check(r: { status: number; url: string }) {
  if (r.status === 0) throw new Error('нет интернета или Google долго не отвечает')
  if (r.status === 401 || r.status === 403 || /accounts\.google\.com/.test(r.url)) throw new Error('нет доступа: попроси открыть таблицу по ссылке')
  if (r.status === 404) throw new Error('таблица удалена или ссылка неверная')
  if (r.status !== 200) throw new Error(`Google ответил ошибкой ${r.status}`)
}
async function page(url: string): Promise<string> { const r = await host.http(url, 60_000); check(r); return r.text }
const inspect = async (sheetId: string) => parseTabs(await page(`${base(sheetId)}/htmlview`))

class AppZip implements Zip {
  constructor(readonly id: number) {}
  text(name: string) { return host.bookText(this.id, name) }
  photo(name: string, known: number) { return host.bookPhoto(this.id, name, known) }
  close() { host.closeBook(this.id) }
}
type Book = Workbook<AppZip> | { sheets(names: string[]): Promise<Sheet[]>; zip?: undefined }

async function withBook<T>(sheetId: string, tabs: Tab[], fn: (wb: Book) => Promise<T>): Promise<T> {
  if (host.light) return fn({ sheets: (names) => Promise.all(tabs.filter((t) => names.includes(t.name)).map(async (t) => parseCsv(t.name, await csvOf(sheetId, t)))) })
  const r = await host.openBook(`${base(sheetId)}/export?format=xlsx`)
  check(r)
  const zip = new AppZip(r.id)
  try { return await fn(new Workbook(zip)) } finally { zip.close() }
}

const csvOf = (sheetId: string, t: Tab) => page(`${base(sheetId)}/export?format=csv&gid=${t.gid}`)

async function syncSource(s: Source, opts: { force?: boolean; wb?: Book } = {}) {
  try {
    if (!s.tabs.length) throw new Error('не выбрана ни одна вкладка')
    const csv: string[] = []
    for (const t of s.tabs) csv.push(await csvOf(s.sheetId, t))
    const hash = host.sha1(csv.join(''))
    if (opts.force || hash !== s.hash || s.error) {
      const run = async (wb: Book) => {
        const items: ParsedItem[] = []
        const photos: PhotoRef[] = []
        for (const sheet of await wb.sheets(s.tabs.map((t) => t.name))) {
          const p = parseSheet(sheet, s.skip, s.fix)
          items.push(...p.items)
          photos.push(...p.photos)
        }
        // Пустой результат — скорее поломка таблицы, чем распродажа: старое не трогаем.
        if (!items.length) throw new Error('не нашёл в таблице товаров: проверь вкладки и заголовки колонок')
        await savePhotos(wb, photos)
        const id = (i: ParsedItem) => `${i.key}|${i.size}`
        const seen = new Map(db.items.filter((i) => i.sourceId === s.id).map((i) => [id(i), i.createdAt])) // дата появления переживает обновление
        const now = new Date()
        if (!db.sources.includes(s)) return // таблицу удалили, пока она загружалась
        db.items = [...db.items.filter((i) => i.sourceId !== s.id), ...items.map((i) => ({ ...i, sourceId: s.id, createdAt: seen.get(id(i)) ?? now }))]
      }
      await (host.light ? run({ sheets: async () => s.tabs.map((t, i) => parseCsv(t.name, csv[i])) }) : opts.wb ? run(opts.wb) : withBook(s.sheetId, s.tabs, run))
      if (s.hash && hash !== s.hash) s.changedAt = new Date()
      s.hash = hash
    }
    s.checkedAt = new Date()
    s.error = null
  } catch (e) {
    s.error = message(e).slice(0, 200)
  }
  save()
}

const GOOD_PHOTO = 400
async function savePhotos(wb: Book, refs: PhotoRef[]) {
  const done = new Set<string>()
  // Сначала надёжно привязанные фото, «свисающие» — только если других нет.
  for (const ref of [...refs].sort((a, b) => Number(a.loose) - Number(b.loose))) {
    const known = db.products[ref.key]?.photoSize ?? 0
    if (done.has(ref.key) || known >= GOOD_PHOTO || (ref.loose && known > 0)) continue
    done.add(ref.key)
    const got = !wb.zip ? null : ref.media ? await wb.zip.photo(ref.media, known) : PHOTO_HOSTS.test(ref.url!) ? await host.webPhoto(ref.url!, known, false) : null
    if (got) Object.assign(extra(ref.key), { photo: got.photo, photoSize: got.width })
  }
}

// --- Очередь и расписание
const busy = new Set<number>()
let tail: Promise<unknown> = Promise.resolve()
function enqueue(id: number, force = false) {
  if (busy.has(id)) return
  busy.add(id)
  tail = tail.then(async () => {
    const s = db.sources.find((x) => x.id === id)
    if (s) await syncSource(s, { force })
  }).catch(() => {}).then(() => {
    busy.delete(id)
    host.changed()
    if (!busy.size) void findPhotos().catch(() => {})
  })
}
const EVERY = (host.light ? 15 : 180) * 60_000
function tick(all: boolean) {
  for (const s of db.sources) if (s.inStock && (all || !s.checkedAt || Date.now() - s.checkedAt.getTime() > EVERY)) enqueue(s.id)
  if (!busy.size) void findPhotos().catch(() => {}) // таблицы свежие — фото всё равно доищем
}

// --- Недостающие фото: по одной странице в секунду, каждую модель раз в месяц
let searching = false
const hostOf = (u: string) => u.match(/^https:\/\/([^/]+)/)?.[1] ?? ''
async function findPhotos() {
  if (searching || host.light) return
  searching = true
  let found = 0
  let n = 0
  try {
    const since = Date.now() - RETRY_DAYS * 86_400_000
    const todo = catalog().products.filter((p) => p.sku && p.k.length >= 6 && p.ps < ENOUGH && (db.products[p.k]?.photoTriedAt ?? 0) < since)
    if (!todo.length) return
    const get = async (u: string) => { const r = await host.http(u, 25_000); return r.status === 200 ? r.text : '' }
    const site = hostOf(SITEMAP)
    const urls: string[] = []
    for (const map of locs(await get(SITEMAP)).filter((u) => /sitemap-products/.test(u) && hostOf(u) === site)) urls.push(...locs(await get(map)))
    const pages = urls.map(pageOf)
    for (const p of todo) {
      let ok = false
      for (const url of brandPhotos(p.b, p.sku!)) {
        const got = ok ? null : await host.webPhoto(url, p.ps, true)
        if (got) { Object.assign(extra(p.k), { photo: got.photo, photoSize: got.width }); ok = true; found++ }
      }
      for (const url of ok ? [] : candidates(p.k, p.n, pages)) {
        const image = pagePhoto(await get(url), p.k)
        const full = image?.startsWith('/') ? `https://${site}${image}` : image
        const got = full && hostOf(full) === site ? await host.webPhoto(full, p.ps, true) : null
        if (got) { Object.assign(extra(p.k), { photo: got.photo, photoSize: got.width }); ok = true; found++ }
        await host.sleep(1000)
        if (ok) break
      }
      extra(p.k).photoTriedAt = Date.now()
      if (++n % 25 === 0) { save(); host.changed() }
    }
  } finally {
    searching = false
    if (n) save()
    if (found) host.changed()
  }
}

// --- Поиск по фото: оболочка прислала сходство с каждым фото и надписи со снимка
const lookalike = (s: string) => s.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2') // распознавание путает эти пары
function match({ scores, texts }: { scores: Record<string, number>; texts: string[] }) {
  const products = catalog().products
  const lines = texts.map((t) => lookalike(keyOf(t)))
  const exact = products.filter((p) => p.sku && p.k.length >= 6 && /\d/.test(p.k) && lines.some((l) => l.includes(lookalike(p.k)))).map((p) => p.k)
  const seen = texts.join(' ').toUpperCase().match(/\b[A-Z]{2}\d{4}[- ]\d{3}\b/)?.[0].replace(' ', '-') ?? null
  const similar = products.map((p) => ({ k: p.k, s: scores[p.p?.split('/').pop() ?? ''] ?? 0 })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 24)
  return { exact, sku: seen, similar }
}

// --- Адреса
interface Body { links?: string; name?: string; contact?: string | null; place?: string | null; inStock?: boolean; tabs?: Tab[]; skip?: string[]; retail?: number | null }
class Fail extends Error { constructor(readonly status: number, text: string) { super(text) } }

async function route(method: string, path: string, b: Body): Promise<unknown> {
  const [, kind, rawId, action] = path.split('/')
  if (!kind) return (index ??= JSON.stringify({ ...catalog(), photo: !host.light }))
  if (kind === 'photo') return match(b as never)
  if (kind === 'products') {
    const retail = b.retail ?? null
    if (retail !== null && !(Number.isInteger(retail) && retail >= 100 && retail < 100_000_000)) throw new Fail(400, 'цена должна быть числом в рублях')
    extra(decodeURIComponent(rawId)).retail = retail
    save()
    return { ok: true }
  }
  if (kind !== 'sources') throw new Fail(404, 'нет такого адреса')
  if (!rawId) return method === 'POST' ? { results: await add(String(b.links ?? '')) } : {
    sources: db.sources.map(({ hash: _h, fix: _f, ...s }) => ({ ...s, place: s.place ?? null, items: db.items.filter((i) => i.sourceId === s.id).length, busy: busy.has(s.id) })),
  }
  const s = db.sources.find((x) => x.id === Number(rawId))
  if (!s) throw new Fail(404, 'таблица не найдена')
  if (action === 'tabs') return { tabs: (await inspect(s.sheetId)).tabs }
  if (action === 'sync') { enqueue(s.id); return { ok: true } }
  if (method === 'DELETE') {
    db.sources = db.sources.filter((x) => x !== s)
    db.items = db.items.filter((i) => i.sourceId !== s.id)
  } else {
    if (b.name?.trim()) s.name = b.name.trim().slice(0, 80)
    if (b.contact !== undefined) {
      const url = contactUrl(b.contact)
      if (url === undefined) throw new Fail(400, 'нужна ссылка: vk.com/… или @ник в Telegram')
      s.contact = url
    }
    if (b.place !== undefined) s.place = b.place?.trim().slice(0, 120) || null
    if (typeof b.inStock === 'boolean') s.inStock = b.inStock
    if (b.skip) s.skip = b.skip
    if (b.tabs) s.tabs = b.tabs
    if (b.tabs || b.skip) enqueue(s.id, true)
  }
  save()
  return { ok: true }
}

async function add(text: string) {
  const links = [...new Set(text.match(/https?:\/\/docs\.google\.com\/spreadsheets\/[^\s]+/g) ?? [])].slice(0, 20)
  if (!links.length) throw new Fail(400, 'здесь нет ссылок на Google Таблицы')
  const results: { link: string; ok: boolean; message: string }[] = []
  for (const link of links) {
    const ref = parseLink(link)
    if (!ref) { results.push({ link, ok: false, message: 'это не ссылка на таблицу' }); continue }
    if (db.sources.some((s) => s.sheetId === ref.sheetId)) { results.push({ link, ok: false, message: 'уже добавлена' }); continue }
    try {
      const { title, tabs } = await inspect(ref.sheetId)
      await withBook(ref.sheetId, tabs, async (wb) => {
        const picked = await pickTabs(wb, tabs, ref.gid)
        if (!picked.length) throw new Error('не нашёл вкладку с товарами')
        const s: Source = { id: db.next++, name: title, contact: null, sheetId: ref.sheetId, tabs: picked, inStock: true, skip: [], hash: null, checkedAt: null, changedAt: null, error: null }
        db.sources.push(s)
        await syncSource(s, { force: true, wb })
        results.push({ link, ok: true, message: `${title}: ${db.items.filter((i) => i.sourceId === s.id).length} позиций` })
      })
    } catch (e) {
      results.push({ link, ok: false, message: message(e) })
    }
  }
  if (results.some((r) => r.ok)) void findPhotos().catch(() => {})
  return results
}

async function handle(method: string, path: string, body: string): Promise<{ status: number; body: string }> {
  try {
    const out = await route(method, path, body ? JSON.parse(body) : {})
    return { status: 200, body: typeof out === 'string' ? out : JSON.stringify(out) }
  } catch (e) {
    return { status: e instanceof Fail ? e.status : 502, body: JSON.stringify({ error: message(e) }) }
  }
}

Object.assign(globalThis, { handle, tick })
