import type { Offer, Product } from './api'
import logo from './logo.svg?raw'

// Карточка для истории: картинка 1080×1920. Рисуется на canvas, поэтому то, что
// видно в окне, и есть файл. Продавцов и закупку сюда не передаём.

export interface StoryRow { size: string; price: number | null }
export interface StoryCard { title: string; about: string; footer: string; rows: StoryRow[]; photo: HTMLImageElement | null }
export interface Markup { value: number; unit: 'rub' | 'pct' }

export const W = 1080
export const H = 1920
// Сверху и снизу соцсети кладут свои кнопки: текст держим внутри этих границ.
const SAFE_TOP = 210
const SAFE_BOTTOM = 1670
const PAD = 72
const INK = '#111'
const SOFT = '#6b6b6b'
const LINE = '#dedede'
const TILE = '#f5f5f4'

// Знак сервиса: центр буквы C в нуле, высота 700, ширина 597.5 (от −350 до 247.5).
const MARK = new Path2D(logo.match(/ d="([^"]+)"/)![1])
const MARK_H = 112
const SIGN_H = MARK_H + 46 // знак и слово под ним
function mark(c: CanvasRenderingContext2D, right: number, top: number, height: number, color: string) {
  const k = height / 700
  c.save()
  c.translate(right - 247.487 * k, top + height / 2); c.scale(k, k)
  c.fillStyle = color; c.fill(MARK)
  c.restore()
}

export const oneSize = (z: string) => z === '—' || z === 'OS'
export const offerId = (o: Offer) => [o.s, o.z, o.p, o.n].join('|')
const money = (n: number) => `${n.toLocaleString('ru-RU')} ₽`

/** Цена для клиента: закупка + наценка, вверх до сотни. */
export function withMarkup(cost: number | null, m: Markup): number | null {
  if (cost === null || !m.value) return cost
  return Math.ceil(Math.round(m.unit === 'pct' ? cost * (1 + m.value / 100) : cost + m.value) / 100) * 100
}

// Что предлагать первым: обычная цена → «в пути» → рыночная → цена по запросу → дефект.
const tier = (o: Offer) => (o.n === 'есть дефект' ? 4 : !o.p ? 3 : o.m ? 2 : o.n ? 1 : 0)

/** Лучшее предложение каждого размера. */
export function bestPerSize(p: Product): Offer[] {
  const best = new Map<string, Offer>()
  for (const o of p.o) {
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

export function aboutOf(p: Product): string {
  return [p.c !== 'shoes' ? '' : p.g === 'W' ? 'Женские' : p.g ? 'Детские' : '', p.sku ? `арт. ${p.sku}` : ''].filter(Boolean).join(', ')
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

export async function drawStory(canvas: HTMLCanvasElement, card: StoryCard, alive: () => boolean): Promise<void> {
  const font = (weight: number, size: number) => `${weight} ${size}px 'Inter Tight Variable', 'Helvetica Neue', Arial, sans-serif`
  const text = `${card.title}${card.about}${card.footer}Concierge0123456789 ₽,Размерыценауточняйте`
  await Promise.all([400, 500, 600].map((w) => document.fonts.load(font(w, 40), text)))
  if (!alive()) return

  const c = canvas.getContext('2d')!
  const inner = W - PAD * 2
  const spaced = (em: number, size: number) => { if ('letterSpacing' in c) c.letterSpacing = `${(em * size).toFixed(2)}px` }
  c.textBaseline = 'alphabetic'

  // --- Сначала считаем высоту текста, остальное достаётся фото
  let titleSize = 92
  let title: string[] = []
  for (; titleSize >= 52; titleSize -= 8) {
    c.font = font(500, titleSize); spaced(-0.025, titleSize)
    title = balanced(c, card.title, inner)
    if (title.length <= 2 && title.every((l) => c.measureText(l).width <= inner)) break
  }
  title = title.slice(0, 4)
  c.font = font(400, 36); spaced(0, 36)
  const about = wrap(c, card.about, inner).slice(0, 4)
  const footer = wrap(c, card.footer, inner - 220).slice(0, 3)

  const { rows } = card
  const sizes = rows.map((r) => r.size).filter((z) => !oneSize(z))
  // Одна цена на всё: крупно, размеры строкой ниже.
  const single = rows.length > 0 && rows[0].price !== null && rows.every((r) => r.price === rows[0].price)
  // Размеров много, а цен мало: строка на каждую цену, размеры через запятую.
  const byPrice = new Map<number | null, string[]>()
  for (const x of rows) byPrice.set(x.price, [...(byPrice.get(x.price) ?? []), x.size])
  const grouped = !single && rows.length > 6 && byPrice.size <= 6 && byPrice.size * 2 <= rows.length
  const cols = rows.length > 16 ? 3 : rows.length > 6 ? 2 : 1
  const lines = Math.ceil(rows.length / cols)
  c.font = font(400, 40)
  const groups = grouped ? [...byPrice].sort((x, z) => (x[0] ?? Infinity) - (z[0] ?? Infinity)).map(([price, list]) => ({ price, text: wrap(c, list.join(', '), inner - 300) })) : []
  const singleSizes = single && sizes.length ? balanced(c, `${sizes.length > 1 ? 'Размеры' : 'Размер'} ${sizes.join(', ')}`, inner) : []

  const titleH = title.length * titleSize * 1.04
  const aboutH = about.length ? 20 + about.length * 48 : 0
  const footerH = 44 + Math.max(SIGN_H, footer.length * 46)
  const fixed = 64 + titleH + aboutH + 56 + footerH
  let rowH = cols === 1 ? 96 : 88
  const tableH = () => (single ? 128 + (singleSizes.length ? 12 + singleSizes.length * 50 : 0) : grouped ? groups.reduce((h, g) => h + 36 + g.text.length * 50, 0) : lines * rowH)
  if (!single && !grouped) while (rowH > 60 && fixed + tableH() > SAFE_BOTTOM - 620) rowH -= 2
  const photoH = Math.min(1180, Math.max(560, Math.round(SAFE_BOTTOM - fixed - tableH())))

  // --- Рисуем
  c.fillStyle = '#fff'
  c.fillRect(0, 0, W, H)
  c.fillStyle = TILE
  c.fillRect(0, 0, W, photoH)
  if (card.photo) {
    const { naturalWidth: w, naturalHeight: h } = card.photo
    c.save()
    c.beginPath(); c.rect(0, 0, W, photoH); c.clip()
    c.imageSmoothingQuality = 'high'
    if (hasBackground(card.photo)) { // живой снимок: во всю ширину
      const k = Math.max(W / w, photoH / h)
      c.drawImage(card.photo, (W - w * k) / 2, (photoH - h * k) / 2, w * k, h * k)
    } else {
      const top = SAFE_TOP
      const k = Math.min((W - PAD * 2) / w, (photoH - top - 48) / h, 2)
      c.globalCompositeOperation = 'multiply' // белая подложка фото растворяется в плитке
      c.drawImage(card.photo, (W - w * k) / 2, top + (photoH - top - 48 - h * k) / 2, w * k, h * k)
    }
    c.restore()
  } else {
    const h = Math.min(420, photoH - SAFE_TOP - 48)
    mark(c, W / 2 + (247.487 * h) / 700 + (51 * h) / 700, SAFE_TOP + (photoH - SAFE_TOP - 48 - h) / 2, h, '#dcdcda')
  }

  let y = photoH + 64
  c.fillStyle = INK
  c.font = font(500, titleSize); spaced(-0.025, titleSize)
  for (const l of title) { c.fillText(l, PAD - titleSize * 0.05, y + titleSize * 0.76); y += titleSize * 1.04 }
  if (about.length) {
    y += 20
    c.font = font(400, 36); spaced(0, 36); c.fillStyle = SOFT
    for (const l of about) { c.fillText(l, PAD, y + 34); y += 48 }
  }
  y += 56

  if (single) {
    c.fillStyle = INK
    c.font = font(600, 128); spaced(-0.03, 128)
    c.fillText(money(rows[0].price!), PAD - 6, y + 98); y += 128
    if (singleSizes.length) {
      y += 12
      c.font = font(400, 40); spaced(0, 40)
      for (const l of singleSizes) { c.fillText(l, PAD, y + 38); y += 50 }
    }
  } else if (grouped) {
    spaced(0, 40)
    groups.forEach((g, i) => {
      c.fillStyle = i ? LINE : INK
      c.fillRect(PAD, y, inner, 2)
      y += 18
      c.fillStyle = INK
      c.font = font(400, 40)
      g.text.forEach((l, j) => c.fillText(l, PAD, y + 38 + j * 50))
      c.textAlign = 'right'
      if (g.price === null) { c.fillStyle = SOFT; c.fillText('уточняйте', W - PAD, y + 38) } else { c.font = font(600, 44); c.fillText(money(g.price), W - PAD, y + 39) }
      c.textAlign = 'left'
      y += 18 + g.text.length * 50
    })
  } else if (rows.length) {
    const gap = 56
    const colW = (inner - gap * (cols - 1)) / cols
    const size = cols === 3 ? 32 : Math.min(46, rowH * 0.5)
    spaced(-0.01, size)
    rows.forEach((r, i) => {
      const x = PAD + Math.floor(i / lines) * (colW + gap)
      const top = y + (i % lines) * rowH
      const mid = top + rowH / 2 + size * 0.35
      c.fillStyle = i % lines ? LINE : INK
      c.fillRect(x, top, colW, 2)
      c.fillStyle = INK
      c.font = font(400, size); c.textAlign = 'left'
      c.fillText(oneSize(r.size) ? 'Один размер' : r.size, x, mid)
      c.textAlign = 'right'
      if (r.price === null) { c.fillStyle = SOFT; c.fillText('уточняйте', x + colW, mid) } else { c.font = font(600, size); c.fillText(money(r.price), x + colW, mid) }
    })
    c.textAlign = 'left'
    y += lines * rowH
  }

  // Низ: слева приписка, справа подпись сервиса, по одной нижней линии.
  const end = y + footerH
  c.font = font(400, 36); spaced(0, 36); c.fillStyle = SOFT
  footer.forEach((l, i) => c.fillText(l, PAD, end - 8 - (footer.length - 1 - i) * 46))
  c.font = font(500, 34); spaced(-0.01, 34); c.fillStyle = INK; c.textAlign = 'right'
  c.fillText('Concierge', W - PAD, end - 8)
  c.textAlign = 'left'
  mark(c, W - PAD, end - SIGN_H, MARK_H, INK)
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
type Action = 'save' | 'copy' | 'airdrop'
interface Shell { messageHandlers?: { image?: { postMessage(m: { action: Action; name: string; data: string }): Promise<boolean> } } }
const shell = () => (window as unknown as { webkit?: Shell }).webkit?.messageHandlers?.image
export const canAirdrop = () => Boolean(shell())

/** true — сделано, false — человек передумал. */
export async function exportStory(canvas: HTMLCanvasElement, action: Action, title: string): Promise<boolean> {
  const name = `${title.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || 'Карточка'}.png`
  const host = shell()
  if (host) return host.postMessage({ action, name, data: canvas.toDataURL('image/png').split(',')[1] })
  const blob = new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('картинка не собралась'))), 'image/png'))
  if (action === 'copy') { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); return true }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(await blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  return true
}
