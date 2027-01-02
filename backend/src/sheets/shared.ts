import { parseSheet, keyOf } from './parse'
import type { Workbook } from './xlsx'

// Правила без базы и сети: общие для сервера и приложения для Mac.

export interface Tab { gid: string; name: string }
// Фото по ссылке из ячейки берём только с известных картиночных хостов.
export const PHOTO_HOSTS = /^https:\/\/([\w-]+\.)*(tildacdn\.com|googleusercontent\.com|userapi\.com|imgur\.com|ibb\.co|postimg\.cc)\//i

export const base = (id: string) => `https://docs.google.com/spreadsheets/d/${id}`

export function parseLink(link: string): { sheetId: string; gid: string | null } | null {
  const id = link.match(/docs\.google\.com\/spreadsheets\/d\/([\w-]{20,})/)?.[1]
  return id ? { sheetId: id, gid: link.match(/[#&?]gid=(\d+)/)?.[1] ?? null } : null
}

// Название таблицы и вкладки из страницы предпросмотра Google.
export function parseTabs(html: string): { title: string; tabs: Tab[] } {
  const unescape = (s: string) => s.replace(/\\x([0-9a-f]{2})|\\u([0-9a-f]{4})/gi, (_, a, b) => String.fromCharCode(parseInt(a ?? b, 16))).replace(/\\(.)/g, '$1')
  const tabs = [...html.matchAll(/items\.push\(\{name: "((?:[^"\\]|\\.)*)".*?gid: "(\d+)"/g)].map((m) => ({ name: unescape(m[1]), gid: m[2] }))
  const title = (html.match(/<title>([^<]*)/)?.[1] ?? 'Таблица').replace(/ - Google.*$/, '').trim()
  if (!tabs.length) throw new Error('не удалось прочитать вкладки таблицы')
  return { title, tabs }
}

// Какие вкладки брать у новой таблицы: со стоком, но не с внутренним учётом.
export async function pickTabs(wb: Pick<Workbook, 'sheets'>, tabs: Tab[], linked: string | null): Promise<Tab[]> {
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

// «vk.com/…» или «@ник» → ссылка. null — убрать контакт, undefined — не ссылка.
export function contactUrl(raw: string | null): string | null | undefined {
  const c = (raw ?? '').trim()
  const url = !c ? null : /^https?:\/\//i.test(c) ? c : /^@/.test(c) ? `https://t.me/${c.slice(1)}` : `https://${c}`
  return url && !/^https?:\/\/[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(url) ? undefined : url
}

// --- Недостающие фото
// Официальные картинки брендов: адрес строится из артикула, поэтому расцветка
// всегда та. На незнакомый артикул эти серверы отвечают ошибкой, а не заглушкой.
export function brandPhotos(brand: string | null, sku: string): string[] {
  const s = sku.trim().toUpperCase()
  const code = s.replace(/[^A-Z0-9]/g, '')
  if (brand === 'New Balance') return [`https://nb.scene7.com/is/image/NB/${code.toLowerCase()}_nb_02_i?wid=1000&fmt=jpeg`]
  if (brand === 'UGG' && /^\d+K?-[A-Z]+$/.test(s)) return [`https://dms.deckers.com/ugg/image/upload/w_1000,f_jpg/v1/${s}_1.png`]
  if (brand === 'Coach' && /^\w+-\w+$/.test(s)) return [`https://coach.scene7.com/is/image/Coach/${s.toLowerCase().replace('-', '_')}_a0?wid=1000&fmt=jpeg`]
  if (brand === 'Under Armour' && /^\d{7}-\d{3}$/.test(s)) return [`https://underarmour.scene7.com/is/image/Underarmour/${s}_DEFAULT?wid=1000&fmt=jpeg`]
  if (brand === 'Puma' && /^\d{6}-\d{2}$/.test(s)) return [`https://images.puma.com/image/upload/f_jpg,b_rgb:ffffff,w_1000,h_1000/global/${s.replace('-', '/')}/sv01/fnd/EEA/fmt/png`]
  if (brand === 'Crocs' && /^\d{6}-\w{3}$/.test(s)) return [`https://media.crocs.com/images/t_pdphero/f_auto%2Cq_auto/products/${s.replace('-', '_')}_ALT100/crocs`]
  if (brand === 'Longchamp') return [code, code.startsWith('L') ? code.slice(1) : `L${code}`].map((c) => `https://www.longchamp.com/dw/image/v2/BCVX_PRD/on/demandware.static/-/Sites-LC-master-catalog/default/images/DIS/${c}_0.png?sw=1000`)
  return []
}

// Остальное — страницы магазина, с которым есть договорённость.
export const SITEMAP = 'https://wayoff.ru/sitemap.xml'
export const ENOUGH = 300 // исходник уже такой ширины — фото не ищем
export const RETRY_DAYS = 30
export const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim())
export interface Page { url: string; key: string; words: Set<string> }
const slug = (u: string) => u.replace(/\/$/, '').split('/').pop()!.toLowerCase()
export const pageOf = (url: string): Page => ({ url, key: keyOf(slug(url)), words: new Set(slug(url).split('-')) })

// Кандидаты: артикул в адресе, иначе — самые похожие названия.
export function candidates(key: string, name: string, pages: Page[]): string[] {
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

// Адрес фото, если артикул на странице совпал с нашим.
export function pagePhoto(html: string, key: string): string | null {
  const skus = [...html.matchAll(/"(?:sku|mpn)"\s*:\s*"([^"]+)"/g)].map((m) => keyOf(m[1]))
  return skus.includes(key) ? html.match(/property="og:image"\s+content="([^"]+)"/)?.[1] ?? null : null
}
