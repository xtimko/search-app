// Размеры из таблиц поставщиков → единый вид. Сетка US→EU снята с таблицы, где у
// каждой пары указаны оба размера (≈1500 строк), поэтому это данные, а не догадка.

export interface Size { size: string; eu: number | null; approx: boolean }

type Gender = string | null

const nikeM: Record<number, number> = {
  3.5: 35.5, 4: 36, 4.5: 36.5, 5: 37.5, 5.5: 38, 6: 38.5, 6.5: 39, 7: 40, 7.5: 40.5, 8: 41, 8.5: 42, 9: 42.5, 9.5: 43,
  10: 44, 10.5: 44.5, 11: 45, 11.5: 45.5, 12: 46, 12.5: 47, 13: 47.5, 14: 48.5, 15: 49.5,
}
const nbM: Record<number, number> = {
  4: 36, 4.5: 37, 5: 37.5, 5.5: 38, 6: 38.5, 6.5: 39.5, 7: 40, 7.5: 40.5, 8: 41.5, 8.5: 42, 9: 42.5, 9.5: 43,
  10: 44, 10.5: 44.5, 11: 45, 11.5: 45.5, 12: 46.5, 12.5: 47, 13: 47.5,
}
const onM: Record<number, number> = { ...nikeM, 11.5: 46, 12: 47, 12.5: 47.5, 13: 48 }
const onW: Record<number, number> = { 5: 36, 5.5: 36.5, 6: 37, 6.5: 37.5, 7: 38, 7.5: 38.5, 8: 39, 8.5: 40, 9: 40.5, 9.5: 41, 10: 42, 10.5: 42.5, 11: 43 }
const pumaM: Record<number, number> = { 4: 35.5, 4.5: 36, 5: 37, 5.5: 37.5, 6: 38, 6.5: 38.5, 7: 39, 7.5: 40, 8: 40.5, 8.5: 41, 9: 42, 9.5: 42.5, 10: 43, 10.5: 44, 11: 44.5, 11.5: 45, 12: 46 }

export function usToEu(us: number, brand: string | null, gender: Gender): number | null {
  const w = gender === 'W'
  if (brand === 'adidas' || brand === 'Yeezy') return round3(36 + (us - (w ? 5 : 4)) * (4 / 3))
  if (brand === 'New Balance' || brand === 'ASICS') return nbM[w ? us - 1.5 : us] ?? null
  if (brand === 'On') return (w ? onW : onM)[us] ?? null
  if (brand === 'Puma') return pumaM[w ? us - 1.5 : us] ?? null
  if (brand === 'UGG') return us + (w || gender === null ? 31 : 33)
  return nikeM[w ? us - 1.5 : us] ?? null
}

// Трети adidas: 42.667 и т. п.
function round3(n: number): number { return Math.round(n * 3) / 3 }

export function euLabel(eu: number): string {
  const whole = Math.floor(eu + 0.01)
  const rest = eu - whole
  if (rest > 0.2 && rest < 0.4) return `${whole}⅓`
  if (rest > 0.6 && rest < 0.7) return `${whole}⅔`
  return rest > 0.4 ? `${whole}.5` : String(whole)
}

const num = (s: string) => Number(s.replace(',', '.'))
const isEu = (n: number) => n >= 15 && n <= 52

function eu(n: number, approx = false): Size { return { size: euLabel(n), eu: n, approx } }

// Ячейка размера. system — что сказано в заголовке колонки.
export function parseSize(raw: string, system: 'us' | 'eu' | null, brand: string | null, gender: Gender): Size | null {
  const s = raw.trim().replace(/^р\.?\s*/i, '').replace(/\s+/g, ' ')
  if (!s || s === '-') return null
  if (/^(os|ns|one size|onesize)$/i.test(s)) return { size: 'OS', eu: null, approx: false }
  if (/^(xx?s|s|m|l|x{1,3}l|[23]xl)$/i.test(s)) return { size: s.toUpperCase(), eu: null, approx: false }

  const both = s.match(/([\d.,]+)\s*eu/i)
  if (both) return eu(num(both[1]))
  const third = s.match(/^(\d{2})\s*([12])\/3$/)
  if (third) return eu(round3(Number(third[1]) + Number(third[2]) / 3))
  const usOnly = s.match(/^us\s*([\d.,]+)|^([\d.,]+)\s*us/i)
  let n = num(usOnly ? usOnly[1] ?? usOnly[2] : s)
  // Google Sheets превращает «8.5» в дату 8 мая: 46150 → 8.5.
  if (n > 40000 && n < 60000) {
    const d = new Date(Date.UTC(1899, 11, 30) + n * 86_400_000)
    if (d.getUTCMonth() === 4) n = d.getUTCDate() + 0.5
  }
  const youth = s.match(/^([\d.,]+)\s*y$/i)
  if (youth) { const conv = nikeM[num(youth[1])]; if (conv) return eu(conv, true) }
  if (!Number.isNaN(n)) {
    if (!usOnly && system !== 'us' && isEu(n)) return eu(n)
    if (usOnly || system === 'us' || n < 15) {
      const conv = usToEu(n, brand, gender)
      return conv ? eu(conv, true) : { size: `US ${n}`, eu: null, approx: false }
    }
  }
  return { size: s.slice(0, 16), eu: null, approx: false }
}

// «Nike Dunk Low "Panda" (42, 41, 26,5, 8,5)» — EU, RU, см и US вперемешку в
// конце названия. EU в такой четвёрке всегда самое большое число.
export function sizeFromName(name: string): { name: string; size: Size } | null {
  const m = name.match(/^(.*?)\s*\(([\d][^()]*)\)\s*$/)
  if (!m) return null
  const parts = m[2].split(/,\s+/).map((p) => p.trim().replace(/,$/, ''))
  if (parts.length < 2) return null
  const range = parts.find((p) => /^\d{2}-\d{2}$/.test(p))
  if (range) return { name: m[1], size: { size: range, eu: null, approx: false } }
  const nums = parts.map(num).filter((n) => isEu(n))
  if (!nums.length) return null
  return { name: m[1], size: eu(Math.max(...nums)) }
}
