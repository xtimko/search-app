import type { Offer, Product } from './api'

// Поиск целиком в браузере: каталог уже загружен, поэтому ответ приходит на
// каждую букву без запросов к серверу.

// Сленг и русские написания → как это называется в таблицах.
const SLANG: [RegExp, string][] = [
  [/^(изи|изик\p{L}*|изя|ези|yzy)$/u, 'yeezy'], [/^(квантум\p{L}*|кванты|qntm)$/u, 'quantum'], [/^(ж|дж)орд\p{L}*$|^aj$|^jordans$/u, 'jordan'],
  [/^(форс\p{L}*|аф1?|af1?)$/u, 'air force'], [/^(данк\p{L}*|dunks|dl)$/u, 'dunk'], [/^самб\p{L}*$/u, 'samba'], [/^газел\p{L}*$/u, 'gazelle'],
  [/^(спез|спец|спеш)\p{L}*$/u, 'spezial'], [/^кампус\p{L}*$/u, 'campus'], [/^суперстар\p{L}*$/u, 'superstar'], [/^(нб|nb|нью|нью-?б[аеэ]л\p{L}*)$/u, 'new balance'], [/^б[аеэ]лл?анс\p{L}*$|^bal+an[cs]e?$/u, 'balance'],
  [/^(найк\p{L}*|nikes)$/u, 'nike'], [/^(адидас\p{L}*|адик\p{L}*)$/u, 'adidas'], [/^пум\p{L}*$/u, 'puma'], [/^спид-?к[еэ]т\p{L}*$/u, 'speedcat'], [/^(уг|угг\p{L}*|uggs)$/u, 'ugg'],
  [/^(тр[еэ]вис\p{L}*|ts|скот\p{L}*)$/u, 'travis'], [/^(слайд\p{L}*|сланц\p{L}*|тапк\p{L}*|slides)$/u, 'slide'], [/^панд\p{L}*$/u, 'panda'], [/^мокк?\p{L}*$/u, 'mocha'],
  [/^он(ы|ки)?$/u, 'on'], [/^клауд?тилт\p{L}*$/u, 'cloudtilt'], [/^клауд$/u, 'cloud'], [/^ас+икс\p{L}*$/u, 'asics'], [/^ванс\p{L}*$/u, 'vans'], [/^салом\p{L}*$/u, 'salomon'], [/^тимб\p{L}*$/u, 'timberland'],
  [/^кортез\p{L}*$/u, 'cortez'], [/^тасман\p{L}*$/u, 'tasman'], [/^таз+\p{L}*$/u, 'tazz'], [/^лонгшам\p{L}*$/u, 'longchamp'], [/^жакм\p{L}*$/u, 'jacquemus'], [/^коуч$/u, 'coach'], [/^крокс\p{L}*$/u, 'crocs'],
  [/^(лоу|низк\p{L}*)$/u, 'low'], [/^(хай|высок\p{L}*)$/u, 'high'], [/^мид$/u, 'mid'], [/^фрагмент$/u, 'fragment'], [/^оникс$/u, 'onyx'], [/^(гор-?текс|gtx|gore-tex)$/u, 'gore'],
  [/^ч[её]рн\p{L}*$/u, 'black'], [/^бел(ый|ые|ая|ое|ых)$/u, 'white'], [/^(сер(ый|ые|ая|ое|ых)|gray)$/u, 'grey'], [/^красн\p{L}*$/u, 'red'], [/^(син(ий|ие|яя|их)|голуб\p{L}*)$/u, 'blue'],
  [/^зел[её]н\p{L}*$/u, 'green'], [/^розов\p{L}*$/u, 'pink'], [/^коричн\p{L}*$/u, 'brown'], [/^беж\p{L}*$/u, 'beige'], [/^ж[её]лт\p{L}*$/u, 'yellow'], [/^(сумк\p{L}*|bags?)$/u, 'сумка'],
]
const STOP = /^(размер\p{L}*|р-?р|р|eu|еу|на|и|в|с|x|х|есть|нужн\p{L}*|ищу|кроссовк\p{L}*|кросс\p{L}*|пар\p{L}*|air)$/u
const LETTERS = new Set(['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'OS'])

export interface Query { words: string[]; sizes: string[] }

// Полуразмер, к которому относится EU: 42⅓ → 42, 42⅔ → 42.5.
export function bucket(eu: number): string {
  const w = Math.floor(eu + 0.01)
  const r = eu - w
  return r < 0.4 ? String(w) : `${w}.5`
}
export const sizeKey = (o: Offer): string => (o.e !== null ? bucket(o.e) : o.z)

const US_EU: Record<string, string> = { '4': '36', '4.5': '36.5', '5': '37.5', '5.5': '38', '6': '38.5', '6.5': '39', '7': '40', '7.5': '40.5', '8': '41', '8.5': '42', '9': '42.5', '9.5': '43', '10': '44', '10.5': '44.5', '11': '45', '11.5': '45.5', '12': '46', '13': '47.5' }

export function parseQuery(raw: string): Query {
  const sizes: string[] = []
  let s = raw.toLowerCase().replace(/(\d),(\d)/g, '$1.$2').replace(/[«»"“”()]/g, ' ')
  s = s.replace(/\bus\s*(\d{1,2}(?:\.5)?)(?!\d)|(?<![\d.])(\d{1,2}(?:\.5)?)\s*us\b/g, (_, a, b) => { const e = US_EU[a ?? b]; if (e) sizes.push(e); return ' ' })
  s = s.replace(/(?<![\d.])(\d{2}) ?([12])\/3/g, (_, n, t) => { sizes.push(t === '1' ? n : `${n}.5`); return ' ' })
  s = s.replace(/(^|\s)(aj|jordan|джордан|y|yeezy|nb|нб)(\d+)/g, (_, sp, a, n) => `${sp}${a === 'y' ? 'yeezy' : a} ${n}`)
  const words: string[] = []
  for (const t of s.split(/[\s/]+/)) {
    if (!t) continue
    if (/^(3[4-9]|4\d)(\.5)?$/.test(t)) { sizes.push(t); continue }
    if (LETTERS.has(t.toUpperCase()) && t !== 'os') { sizes.push(t.toUpperCase()); continue }
    if (STOP.test(t)) continue
    const slang = SLANG.find(([re]) => re.test(t))?.[1]
    words.push(...(slang ? slang.split(' ') : [t]).filter((w) => w !== 'air'))
  }
  return { words: [...new Set(words.map(plain))].filter(Boolean), sizes: [...new Set(sizes)] }
}

const FROM = 'абвгдеёжзийклмнопрстуфхцчшщыэюя'
const TO = 'abvgdeejziiklmnoprstufhccssyeua'
const plain = (s: string) => s.replace(/[а-яё]/g, (c) => TO[FROM.indexOf(c)] ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '')

const docs = new WeakMap<Product, string[]>()
function docOf(p: Product): string[] {
  let d = docs.get(p)
  if (!d) {
    d = [...new Set(`${p.n} ${p.b ?? ''} ${p.w}`.toLowerCase().replace(/gray/g, 'grey').replace(/([a-z])-(?=[a-z])/g, '$1 ').split(/[\s\-/&]+/).map(plain).filter(Boolean))]
    docs.set(p, d)
  }
  return d
}

// Насколько слово запроса подходит товару: 3 — точно, 2 — начало слова, 1 — с опечаткой.
function hit(word: string, p: Product): number {
  const doc = docOf(p)
  if (doc.includes(word)) return 3
  const numeric = /^\d+$/.test(word)
  if (word.length >= 4 && p.k.toLowerCase().includes(word)) return 3
  if (numeric && word.length < 3) return 0
  if (word.length >= 2 && doc.some((d) => d.startsWith(word))) return 2
  if (word.length >= 4 && doc.some((d) => d.includes(word))) return 2
  if (numeric || word.length < 4) return 0
  const max = word.length >= 7 ? 2 : 1
  return doc.some((d) => d[0] === word[0] && Math.abs(d.length - word.length) <= max && distance(d, word, max) <= max) ? 1 : 0
}

function distance(a: string, b: string, max: number): number {
  let prev2: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1)
    }
    if (Math.min(...cur) > max) return max + 1
    prev2 = prev; prev = cur
  }
  return prev[b.length]
}

export interface Match { p: Product; score: number }

// Все слова должны найтись. Если так не нашлось ничего — показываем самое близкое.
export function findProducts(products: Product[], words: string[]): { matches: Match[]; loose: boolean } {
  if (!words.length) return { matches: products.map((p) => ({ p, score: 0 })), loose: false }
  // Артикул с пробелом или дефисом: «DD1391 100».
  const joined = words.join('').toUpperCase()
  if (words.length > 1 && /\d{3}/.test(joined) && joined.length >= 8) {
    const bySku = products.filter((p) => p.k.includes(joined))
    if (bySku.length) return { matches: bySku.map((p) => ({ p, score: 3 })), loose: false }
  }
  const scored = products.map((p) => {
    const hits = words.map((w) => hit(w, p))
    return { p, found: hits.filter(Boolean).length, score: Math.min(...hits.filter(Boolean), 3), sum: hits.reduce((a, b) => a + b, 0) }
  })
  const full = scored.filter((s) => s.found === words.length)
  if (full.length) {
    // Есть точные совпадения — опечаточные только мешают.
    const exact = full.filter((s) => s.score > 1)
    return { matches: exact.length ? exact : full, loose: false }
  }
  const top = Math.max(...scored.map((s) => s.sum))
  return top < 3 ? { matches: [], loose: false } : { matches: scored.filter((s) => s.sum === top), loose: true }
}
