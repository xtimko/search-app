import type { Sheet } from './xlsx'

// Вкладка из CSV: тот же вид, что у разбора .xlsx, но без фото. Весит десятки
// килобайт вместо десятков мегабайт, поэтому телефон читает таблицы так.

const letter = (i: number): string => (i < 26 ? '' : letter(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26))

// CSV отдаёт числа как на экране («14 400», «44,5»), в .xlsx они лежат как 14400 и 44.5.
const plain = (s: string) => (/^\d{1,3}( \d{3})+(,\d+)?$|^\d+,\d+$/.test(s) ? s.replace(/ /g, '').replace(',', '.') : s)

export function parseCsv(name: string, text: string): Sheet {
  const rows: Sheet['rows'] = new Map()
  let cells = new Map<string, string>()
  let row = 1
  let col = 0
  let value = ''
  let quoted = false
  const cell = () => {
    const clean = value.replace(/[\s\u00a0\u202f]+/g, ' ').trim()
    if (clean && !/^#(REF|N\/A|VALUE|NAME|ERROR|DIV\/0|NUM|NULL)[!?]?$/.test(clean)) cells.set(letter(col), plain(clean))
    value = ''
    col++
  }
  const line = () => { cell(); if (cells.size) rows.set(row, cells); cells = new Map(); row++; col = 0 }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') value += c
      else if (text[i + 1] === '"') { value += c; i++ } else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',') cell()
    else if (c === '\n') line()
    else if (c !== '\r') value += c
  }
  if (value || col) line()
  return { name, rows, imageUrls: new Map(), images: [] }
}
