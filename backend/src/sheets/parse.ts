import type { Sheet } from './xlsx'
import { brandOf, genderOf } from './names'
import { parseSize, sizeFromName } from './sizes'

// Разбор вкладки: каждый поставщик ведёт таблицу по-своему, поэтому колонки
// узнаём по заголовкам, а не по месту.

export interface ParsedItem {
  key: string; sku: string | null; name: string | null; section: string | null; gender: string | null
  size: string; eu: number | null; approx: boolean
  price: number | null; market: boolean; qty: number; note: string | null
  place?: string | null // где забрать, если продавец подписал строку адресом
}
export interface PhotoRef { key: string; media?: string; url?: string; loose: boolean }
export interface ParsedSheet { items: ParsedItem[]; photos: PhotoRef[]; columns: string[]; ledger: boolean } // ledger — вкладка внутреннего учёта поставщика

type Role = 'sku' | 'name' | 'section' | 'size' | 'price' | 'market' | 'qty' | 'status' | 'no'

function detect(row: Map<string, string>): { roles: Map<Role, string>; sizeSystem: 'us' | 'eu' | null } {
  const roles = new Map<Role, string>()
  let sizeSystem: 'us' | 'eu' | null = null
  const set = (r: Role, col: string) => { if (!roles.has(r)) roles.set(r, col) }
  for (const [col, raw] of row) {
    const h = raw.toLowerCase()
    if (h.length > 40) continue
    if (/артикул|^sku/.test(h)) set('sku', col)
    else if (/наименован|^название/.test(h)) set('name', col)
    else if (/^модель/.test(h)) set('section', col)
    else if (/размер|^size/.test(h)) { set('size', col); sizeSystem = /us/.test(h) ? 'us' : /eu|еу|eur/.test(h) ? 'eu' : null }
    else if (/вход|закуп|сумма|\bпз\b|цена пз|продано/.test(h)) continue // себестоимость и учёт поставщика не берём
    else if (/рыноч/.test(h)) set('market', col)
    else if (/цена|продажа|^план|price/.test(h)) set('price', col)
    else if (/остаток|кол-?во|количество/.test(h)) set('qty', col)
    else if (/статус|стадия|в москве|наличие/.test(h)) set('status', col)
    else if (/^номер/.test(h)) set('no', col)
  }
  // «Модель» — это название, если отдельной колонки с названием нет.
  if (!roles.has('name') && roles.has('section')) { roles.set('name', roles.get('section')!); roles.delete('section') }
  return { roles, sizeSystem }
}

export const keyOf = (sku: string) => sku.toUpperCase().replace(/\(.*?\)/g, '').replace(/[^A-Z0-9]/g, '')

function money(s: string | undefined): number | null {
  if (!s) return null
  const n = Math.round(Number(s.replace(/,\d{2}(?=\D*$)/, '').replace(/[^\d.]/g, '')))
  return n >= 100 && n < 100_000_000 ? n : null
}

const SOLD = /продан|нет в наличии|sold|заказан/i

// Проданную пару часто не удаляют, а пишут вместо цены, кому она ушла: «Иван
// авито 01.12 - 10000». Слова, которые бывают у обычной цены, не в счёт.
const soldInPrice = (s: string) => /[a-zа-яё]{3,}/i.test(s.toLowerCase().replace(/руб\S*|rub|тыс\S*|цена|торг|запрос\S*|договор\S*|usd|eur/g, ''))

// Адрес на месте артикула: «Ленинский проспект».
const placeOf = (s: string | undefined) => (s && !/\d/.test(s) && /^[а-яё]{3,}\s+[а-яё.\s-]{2,}$/i.test(s) ? s.replace(/пропескт/i, 'проспект') : null)

// Колонка с ценами без заголовка: первая безымянная справа от размера, где почти
// одни числа от тысячи.
function unnamedPrice(sheet: Sheet, head: number, size: string): string | undefined {
  const order = (c: string) => c.padStart(3)
  const values = new Map<string, string[]>()
  for (const [r, cells] of sheet.rows) if (r > head) for (const [c, v] of cells) values.set(c, [...(values.get(c) ?? []), v])
  return [...values.keys()].filter((c) => order(c) > order(size) && !sheet.rows.get(head)!.has(c)).sort((a, b) => order(a).localeCompare(order(b)))
    .find((c) => { const all = values.get(c)!; return all.length >= 3 && all.filter((v) => /^\d+(\.0+)?$/.test(v) && Number(v) >= 1000).length > all.length * 0.7 })
}

// Исправленный артикул для конкретной строки: «артикул|название» → верный.
// Название в ключе нужно, чтобы правило не задело строку, которую продавец исправил сам.
export const fixKey = (sku: string, name: string | null) => `${sku}|${name ?? ''}`.toLowerCase()

export function parseSheet(sheet: Sheet, skip: string[] = [], fix: Record<string, string> = {}): ParsedSheet {
  let head = 0
  let det = detect(new Map())
  for (const r of [...sheet.rows.keys()].slice(0, 6)) {
    const d = detect(sheet.rows.get(r)!)
    if (d.roles.has('size') || (d.roles.has('sku') && d.roles.has('name'))) { det = d; head = r; break }
  }
  if (!head) return { items: [], photos: [], columns: [], ledger: false }
  const { roles, sizeSystem } = det
  const ledger = [...sheet.rows.get(head)!.values()].some((h) => /продано|закуп|сумма продаж|где деньги|расход/i.test(h))
  const prev = (col: string) => String.fromCharCode(col.charCodeAt(0) - 1)
  // Артикулы часто стоят без заголовка слева от названия.
  if (!roles.has('sku') && roles.has('name') && roles.get('name')! > 'A') roles.set('sku', prev(roles.get('name')!))

  if (!roles.has('price') && !roles.has('market') && roles.has('size')) {
    const col = unnamedPrice(sheet, head, roles.get('size')!)
    if (col) roles.set('price', col)
  }
  // Артикулы по названиям — для строк, где на месте артикула стоит адрес.
  const skuByName = new Map<string, string | null>()
  for (const [r, cells] of sheet.rows) {
    const sku = cells.get(roles.get('sku') ?? '')
    const name = cells.get(roles.get('name') ?? '')?.toLowerCase()
    if (r > head && name && sku && /\d/.test(sku)) skuByName.set(name, skuByName.has(name) && skuByName.get(name) !== sku ? null : sku)
  }

  const items: ParsedItem[] = []
  const rowKey = new Map<number, string>()
  let section: string | null = null
  let lastSku: string | null = null

  for (const [r, cells] of sheet.rows) {
    if (r <= head) continue
    const get = (role: Role) => { const c = roles.get(role); return c ? cells.get(c) : undefined }
    if (cells.size === 1 && get('section')) { section = get('section')!; continue }

    let sku = get('sku') ?? null
    if (sku && /^\d\.\d+E\d+$/.test(sku)) sku = String(Number(sku)) // длинный номер Google хранит как 3.4175089504E10
    const place = get('name') ? placeOf(sku ?? undefined) : null
    if (place) sku = skuByName.get(get('name')!.toLowerCase()) ?? null
    let maker: string | null = null
    if (sku && !/\d/.test(sku)) { if (get('name') && brandOf(sku)) maker = sku; sku = null } // «-», «LV» — не артикул, но может быть брендом
    // Объединённые ячейки: артикул написан один раз на несколько размеров.
    if (sku) lastSku = sku
    else if (!roles.has('name') && !get('sku')) sku = lastSku
    let name = get('name') ?? (!sku ? get('sku') ?? null : null)
    if (name === '-') name = null
    if (!sku && !name) continue
    const no = get('no')
    if (skip.some((x) => x === no || (sku && x === sku))) continue
    if (sku) sku = fix[fixKey(sku, name)] ?? fix[fixKey(`${sku}.0`, name)] ?? sku // «8000» в .xlsx лежит как 8000.0

    const fromName = name && !roles.has('size') ? sizeFromName(name) : null
    if (fromName) name = fromName.name
    const key = sku ? keyOf(sku) : keyOf(translit(name!))
    if (!key) continue
    rowKey.set(r, key)

    const text = `${name ?? ''} ${maker ?? section ?? ''}`
    const gender = genderOf(name ?? '')
    const size = fromName?.size ?? (get('size') ? parseSize(get('size')!, sizeSystem, brandOf(text), gender) : null)
    const price = money(get('price'))
    const market = money(get('market'))
    const qtyRaw = get('qty')
    const qty = qtyRaw === undefined ? 1 : Math.floor(Number(qtyRaw.replace(',', '.')) || 0)
    const status = get('status') ?? ''
    // Строка с артикулом, но без размера и названия — остаток от распроданной пары.
    if (qty < 1 || SOLD.test(status) || soldInPrice(get('price') ?? '') || (!size && (!name || !(price || market)))) continue

    items.push({
      key, sku: sku?.replace(/\(.*?\)/g, '').trim() ?? null, name, section: maker ?? section, gender,
      size: size?.size ?? '—', eu: size?.eu ?? null, approx: size?.approx ?? false,
      price: price ?? market, market: price === null && market !== null, qty,
      note: /пути|шип/i.test(status) ? 'в пути' : /недостат|брак|дефект/i.test(status) ? 'есть дефект' : null,
      ...(place ? { place } : {}),
    })
  }

  return { items, photos: matchPhotos(sheet, rowKey, head), columns: [...roles.keys()], ledger }
}

// Фото лежат поверх ячеек. Есть колонка «Фото» — фото стоит в своей строке. Нет —
// картинки разложены свободно и свисают на соседние товары; берём только
// однозначные: чужое фото хуже, чем никакого.
function matchPhotos(sheet: Sheet, rowKey: Map<number, string>, head: number): PhotoRef[] {
  const out: PhotoRef[] = []
  for (const [r, url] of sheet.imageUrls) {
    const key = rowKey.get(r)
    if (key) out.push({ key, url, loose: false })
  }
  const photoCols = new Set([...sheet.rows.get(head)!].filter(([, h]) => /фото|photo/i.test(h)).map(([c]) => c))
  const perRow = new Map<number, number>()
  for (const im of sheet.images) perRow.set(im.row, (perRow.get(im.row) ?? 0) + 1)
  for (const im of sheet.images) {
    const key = rowKey.get(im.row)
    if (!key) continue
    let from = im.row
    let to = im.row
    while (rowKey.get(from - 1) === key) from--
    if (photoCols.has(im.col)) {
      // Когда из таблицы удаляют проданные строки, фото съезжают на чужую модель.
      // Фото не в начале своей группы, а первая строка пустая — похоже на это.
      if (im.row === from || perRow.has(from)) out.push({ key, media: im.media, loose: false })
      continue
    }
    while (rowKey.get(to + 1) === key) to++
    const size = to - from + 1
    const inside = Math.min(to, im.row + Math.round(im.rows) - 1) - im.row + 1
    if (perRow.get(im.row) === 1 && size >= 3 && im.row - from <= 1 && inside >= Math.min(size - 1, im.rows * 0.5)) out.push({ key, media: im.media, loose: true })
  }
  return out
}

function translit(s: string): string {
  const from = 'абвгдеёжзийклмнопрстуфхцчшщыэюя'
  const to = 'abvgdeejziiklmnoprstufhccssyeua'
  return s.toLowerCase().replace(/[а-яё]/g, (c) => to[from.indexOf(c)] ?? '')
}
