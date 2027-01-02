import '@fontsource/ibm-plex-mono/400.css'
import type { Offer } from './api'
import logo from './logo.svg?raw'

// Карточка для истории: картинка 1080×1920. Рисуется на canvas, поэтому то, что
// видно в окне, и есть файл. Продавцов и закупку сюда не передаём.

export interface StoryRow { size: string; price: number | null }
export interface StoryCard { title: string; sku: string; status: string; rows: StoryRow[]; drop: boolean; photo: HTMLImageElement | null }
export interface Markup { value: number; unit: 'rub' | 'pct' }

export const W = 1080
export const H = 1920
// Сверху и снизу соцсети кладут свои кнопки: текст держим внутри этих границ.
const SAFE_TOP = 190
const SAFE_BOTTOM = 1700
const PAD = 72
const INK = '#111'
const SOFT = '#6b6b6b'
const LINE = '#dedede'
const TILE = '#f5f5f4'
const FAINT = '#c6c6c3' // артикул и знак: видно, если присмотреться

// Знак сервиса: центр буквы C в нуле, высота 700, ширина 597.5 (от −350 до 247.5).
const MARK = new Path2D(logo.match(/ d="([^"]+)"/)![1])
const MARK_W = 597.487 / 700
function mark(c: CanvasRenderingContext2D, left: number, top: number, height: number, color: string) {
  const k = height / 700
  c.save()
  c.translate(left + 350 * k, top + height / 2); c.scale(k, k)
  c.fillStyle = color; c.fill(MARK)
  c.restore()
}

// Стрелка «график вниз»: ломаная с наконечником. left, mid — левый край и середина по высоте.
function dropArrow(c: CanvasRenderingContext2D, left: number, mid: number, width: number, line: number) {
  const k = width / 20
  const at = (x: number, y: number): [number, number] => [left + x * k, mid + (y - 6) * k]
  c.save()
  c.strokeStyle = INK; c.lineWidth = line; c.lineJoin = 'miter'; c.lineCap = 'butt'
  c.beginPath()
  c.moveTo(...at(0, 0.5)); c.lineTo(...at(6.5, 7)); c.lineTo(...at(11, 2.5)); c.lineTo(...at(19.6, 11.1))
  c.moveTo(...at(13, 11.5)); c.lineTo(...at(20, 11.5)); c.lineTo(...at(20, 4.5))
  c.stroke()
  c.restore()
}

export const oneSize = (z: string) => z === '—' || z === 'OS'
export const offerId = (o: Offer) => [o.s, o.z, o.p, o.n, o.l].join('|')
const money = (n: number) => `${n.toLocaleString('ru-RU')} ₽`

/** Цена для клиента: закупка + наценка, вверх до сотни. */
export function withMarkup(cost: number | null, m: Markup): number | null {
  if (cost === null || !m.value) return cost
  return Math.ceil(Math.round(m.unit === 'pct' ? cost * (1 + m.value / 100) : cost + m.value) / 100) * 100
}

// Что предлагать первым: обычная цена → «в пути» → рыночная → цена по запросу → дефект.
export const tier = (o: Offer) => (o.n === 'есть дефект' ? 4 : !o.p ? 3 : o.m ? 2 : o.n ? 1 : 0)

/** Лучшее предложение каждого размера. */
export function bestPerSize(offers: Offer[]): Offer[] {
  const best = new Map<string, Offer>()
  for (const o of offers) {
    const b = best.get(o.z)
    if (!b || tier(o) < tier(b) || (tier(o) === tier(b) && (o.p ?? 0) < (b.p ?? 0))) best.set(o.z, o)
  }
  return [...best.values()]
}

/** Дешёвые варианты: размеры не дороже 10% от самой низкой цены. */
export function cheap(best: Offer[]): Offer[] {
  const top = Math.min(...best.map(tier))
  const same = best.filter((o) => tier(o) === top)
  const min = Math.min(...same.map((o) => o.p ?? Infinity))
  return same.filter((o) => !o.p || o.p <= min * 1.1)
}

/** Обещать «в наличии» можно, только если ни одна выбранная пара не едет. */
export function statusOf(picked: Offer[], ready: string): string {
  const coming = picked.filter((o) => o.n === 'в пути').length
  return !coming ? ready : coming === picked.length ? 'В пути' : ''
}

// Цена машинописным шрифтом: пробел в нём шириной с цифру и разрывает число, сужаем. Возвращает ширину.
function drawPrice(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, centered: boolean): number {
  const gap = size * 0.3
  const parts = text.split(/\s/)
  const width = parts.reduce((w, p) => w + c.measureText(p).width + gap, -gap)
  let left = centered ? x - width / 2 : x
  c.textAlign = 'left'
  for (const p of parts) { c.fillText(p, left, y); left += c.measureText(p).width + gap }
  c.textAlign = centered ? 'center' : 'left'
  return width
}

function wrap(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = []
  for (const part of text.split('\n')) {
    let line = ''
    for (const word of part.trim().split(/\s+/)) {
      const next = line ? `${line} ${word}` : word
      if (line && c.measureText(next).width > width) { lines.push(line); line = word } else line = next
    }
    if (line) lines.push(line)
  }
  return lines
}
// Строки примерно одной длины, без одинокого слова в конце.
function balanced(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  let best = wrap(c, text, width)
  for (let w = width - 24; w > width / 2; w -= 24) {
    const next = wrap(c, text, w)
    if (next.length > best.length || next.some((l) => c.measureText(l).width > w)) break
    best = next
  }
  return best
}

// Всё стоит на одной вертикальной оси: пара, название, цена, размеры. Текст мелкий,
// главное здесь фото и воздух. Название — гротеск, факты — шрифт печатной машинки.
export async function drawStory(canvas: HTMLCanvasElement, card: StoryCard, alive: () => boolean): Promise<void> {
  const sans = (size: number) => `400 ${size}px 'Inter Tight Variable', 'Helvetica Neue', Arial, sans-serif`
  const mono = (size: number) => `400 ${size}px 'IBM Plex Mono', 'Courier New', monospace`
  await Promise.all([
    document.fonts.load(sans(40), `${card.title}Aя`),
    document.fonts.load(mono(40), `${card.sku}${card.status}${card.rows.map((r) => r.size).join('')}0123456789 ₽,Ценапозапросу`),
  ])
  if (!alive()) return

  const c = canvas.getContext('2d')!
  const mid = W / 2
  const inner = W - PAD * 2
  c.textBaseline = 'alphabetic'

  // --- Размеры с одной ценой стоят вместе, дешёвые выше
  const byPrice = new Map<number | null, string[]>()
  for (const r of card.rows) byPrice.set(r.price, [...(byPrice.get(r.price) ?? []), ...(oneSize(r.size) ? [] : [r.size])])
  const groups = [...byPrice].map(([price, sizes]) => ({ price, sizes })).sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity))
  const label = (price: number | null) => (price === null ? 'Цена по запросу' : money(price))

  // --- Считаем высоту текста, остальное достаётся фото
  c.font = sans(50)
  const title = balanced(c, card.title, 800).slice(0, 4)
  const titleH = title.length * 60

  // До трёх цен: под каждой размеры в кружках. Больше: список по обе стороны оси.
  const ringed = groups.length <= 3
  const RING = 88
  c.font = mono(28)
  const rings = ringed ? groups.map((g) => ringRows(c, g.sizes, RING, inner)) : []
  c.font = mono(32)
  const list = ringed ? [] : groups.map((g) => ({ price: g.price, lines: wrap(c, g.sizes.join(', '), inner / 2 - 40) }))
  const ringedH = (i: number) => 34 + (rings[i].length ? 46 + rings[i].length * (RING + 14) - 14 : 0)
  const listH = (g: { lines: string[] }) => Math.max(1, g.lines.length) * 44 + 24
  const pricesH = ringed ? groups.reduce((h, _, i) => h + ringedH(i) + (i ? 64 : 0), 0) : list.reduce((h, g) => h + listH(g), 0) - 24
  const textH = titleH + (groups.length ? 40 + pricesH : 0) + (card.status ? 92 : 0)
  const photoH = Math.min(1160, Math.max(640, Math.round(SAFE_BOTTOM - textH - 92)))

  // --- Блок с парой
  c.fillStyle = '#fff'
  c.fillRect(0, 0, W, H)
  c.fillStyle = TILE
  c.fillRect(0, 0, W, photoH)
  const live = card.photo !== null && hasBackground(card.photo)
  const foot = photoH - 44 // нижняя линия артикула и знака
  const MARK_H = 72
  if (card.photo) {
    const { naturalWidth: w, naturalHeight: h } = card.photo
    c.save()
    c.beginPath(); c.rect(0, 0, W, photoH); c.clip()
    c.imageSmoothingQuality = 'high'
    if (live) { // живой снимок: во всю ширину
      const k = Math.max(W / w, photoH / h)
      c.drawImage(card.photo, (W - w * k) / 2, (photoH - h * k) / 2, w * k, h * k)
    } else {
      const room = foot - MARK_H - 20 - SAFE_TOP
      const k = Math.min(inner / w, room / h, 2)
      c.globalCompositeOperation = 'multiply' // белая подложка фото растворяется в плитке
      c.drawImage(card.photo, (W - w * k) / 2, SAFE_TOP + (room - h * k) / 2, w * k, h * k)
    }
    c.restore()
    mark(c, W - PAD - MARK_H * MARK_W, foot - MARK_H, MARK_H, live ? 'rgb(255 255 255 / .8)' : FAINT)
  } else {
    const h = 380
    mark(c, mid - (h * MARK_W) / 2, SAFE_TOP + (photoH - SAFE_TOP - 60 - h) / 2, h, '#dcdcda')
  }
  if (card.sku) {
    c.font = mono(26)
    c.textAlign = 'left'; c.fillStyle = live ? 'rgb(255 255 255 / .8)' : '#a9a9a6'
    c.fillText(card.sku, PAD, foot)
  }

  // --- Текст по оси, в середине оставшегося белого поля
  let y = photoH + Math.max(92, (SAFE_BOTTOM - photoH - textH) / 2 + 24)
  c.textAlign = 'center'
  c.fillStyle = INK
  c.font = sans(50)
  for (const l of title) { c.fillText(l, mid, y + 42); y += 60 }

  if (groups.length) y += 40
  if (ringed) groups.forEach((g, i) => {
    if (i) y += 64
    c.fillStyle = INK
    c.font = mono(46)
    const width = drawPrice(c, label(g.price), mid, y + 34, 46, true)
    if (card.drop && !i && g.price !== null) dropArrow(c, mid + width / 2 + 22, y + 17, 50, 3.5)
    y += 34
    if (!rings[i].length) return
    y += 46
    c.font = mono(28)
    c.strokeStyle = INK; c.lineWidth = 1.5
    for (const row of rings[i]) {
      let x = mid - row.width / 2
      for (const r of row.items) {
        c.beginPath(); c.roundRect(x + 1, y + 1, r.width - 2, RING - 2, RING / 2); c.stroke()
        c.fillText(r.size, x + r.width / 2, y + RING / 2 + 10)
        x += r.width + 14
      }
      y += RING + 14
    }
    y -= 14
  })
  else {
    c.fillStyle = LINE
    c.fillRect(mid - 1, y, 2, pricesH)
    list.forEach((g, n) => {
      c.font = mono(32)
      c.fillStyle = SOFT; c.textAlign = 'right'
      g.lines.forEach((l, i) => c.fillText(l, mid - 36, y + 33 + i * 44))
      c.fillStyle = INK; c.textAlign = 'left'
      const width = drawPrice(c, g.price === null ? 'по запросу' : money(g.price), mid + 36, y + 33, 32, false)
      if (card.drop && !n && g.price !== null) dropArrow(c, mid + 36 + width + 16, y + 22, 38, 3)
      y += listH(g)
    })
    y -= 24
  }

  if (card.status) {
    c.font = mono(30); c.textAlign = 'center'; c.fillStyle = SOFT
    c.fillText(card.status, mid, y + 64 + 24)
  }
  c.textAlign = 'left'
}

interface RingRow { width: number; items: { size: string; width: number }[] }
// Кружки с размерами, строками по центру. Длинные вроде «38-42» вытягиваются в капсулу.
function ringRows(c: CanvasRenderingContext2D, sizes: string[], ring: number, width: number): RingRow[] {
  const items = sizes.map((size) => ({ size, width: Math.max(ring, c.measureText(size).width + 18) }))
  const total = items.reduce((w, i) => w + i.width + 14, -14)
  const goal = total / Math.ceil(total / width) + ring // строки примерно одной длины
  const rows: RingRow[] = []
  for (const i of items) {
    const row = rows[rows.length - 1]
    if (row && row.width + 14 + i.width <= Math.min(width, goal)) { row.items.push(i); row.width += 14 + i.width } else rows.push({ width: i.width, items: [i] })
  }
  return rows
}

// Предметное фото на белом или снимок со своим фоном: смотрим на края кадра.
function hasBackground(img: HTMLImageElement): boolean {
  const n = 24
  const t = document.createElement('canvas')
  t.width = t.height = n
  const c = t.getContext('2d')!
  c.fillStyle = '#fff'; c.fillRect(0, 0, n, n)
  c.drawImage(img, 0, 0, n, n)
  const { data } = c.getImageData(0, 0, n, n)
  let white = 0
  let all = 0
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (x && y && x < n - 1 && y < n - 1) continue
    const i = (y * n + x) * 4
    all++
    if (Math.min(data[i], data[i + 1], data[i + 2]) > 236) white++
  }
  return white / all < 0.2
}

// --- Куда отдать картинку. В приложении для Mac это делает оболочка, в браузере — он сам.
type Action = 'save' | 'copy' | 'airdrop' | 'share'
interface Shell { messageHandlers?: { image?: { postMessage(m: { action: Action; name: string; data: string }): Promise<boolean> } } }
const shell = () => (window as unknown as { webkit?: Shell }).webkit?.messageHandlers?.image
export const canAirdrop = () => Boolean(shell())
// На телефоне «скачать» прячет картинку в файлы, а «Поделиться» ведёт сразу в Telegram или в фото.
export const canShare = () => !shell() && matchMedia('(pointer: coarse)').matches && Boolean(navigator.canShare?.({ files: [new File([], 'a.png', { type: 'image/png' })] }))

/** true — сделано, false — человек передумал. */
export async function exportStory(canvas: HTMLCanvasElement, action: Action, title: string): Promise<boolean> {
  const name = `${title.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || 'Карточка'}.png`
  const host = shell()
  if (host) return host.postMessage({ action, name, data: canvas.toDataURL('image/png').split(',')[1] })
  const blob = new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('картинка не собралась'))), 'image/png'))
  if (action === 'copy') { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); return true }
  if (action === 'share') {
    try { await navigator.share({ files: [new File([await blob], name, { type: 'image/png' })] }); return true } catch (e) { if ((e as Error).name === 'AbortError') return false; throw e }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(await blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  return true
}
