import { prisma } from '../db'
import { build, dropIndex } from './catalog'
import { brandPhotos, candidates, ENOUGH, locs, pageOf, pagePhoto, RETRY_DAYS, SITEMAP } from './shared'
import { storePhoto } from './sync'

// Недостающие фото. С магазином есть договорённость на фото; берём бережно:
// только открытая для роботов карта сайта и страницы товаров, по одной в
// секунду, каждую модель один раз. Фото принимаем, лишь если артикул на странице
// совпал с нашим: похожее название — это часто другая расцветка.
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function text(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(25_000) })
  return res.ok ? res.text() : ''
}

async function productPages(): Promise<string[]> {
  const maps = locs(await text(SITEMAP)).filter((u) => /sitemap-products/.test(u) && new URL(u).host === new URL(SITEMAP).host)
  const out: string[] = []
  for (const map of maps) out.push(...locs(await text(map).catch(() => '')))
  return out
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
    const pages = (await productPages().catch(() => [])).map(pageOf)
    for (const p of todo) {
      checked++
      let official = false
      for (const url of brandPhotos(p.b, p.sku!)) {
        const res = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null)
        if (res?.ok && (await storePhoto(p.k, Buffer.from(await res.arrayBuffer()), p.ps).catch(() => 0)) > 0) { official = true; found++; break }
      }
      for (const url of official ? [] : candidates(p.k, p.n, pages)) {
        const started = Date.now()
        const html = await text(url).catch(() => '')
        const image = pagePhoto(html, p.k)
        let ok = false
        if (image && new URL(image, url).host === new URL(url).host) {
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
