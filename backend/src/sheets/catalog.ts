import crypto from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { prisma } from '../db'
import { assemble } from './assemble'

// Весь каталог — один компактный JSON (десятки КБ в gzip). Поиск и фильтры
// работают в браузере: отклик мгновенный, а сервер на запросы не тратится.

let cache: { body: Buffer; etag: string } | null = null
let building: Promise<{ body: Buffer; etag: string }> | null = null
let version = 0
export function dropIndex() { cache = null; building = null; version++ }

export async function getIndex() {
  if (cache) return cache
  const v = version
  building ??= build().then((data) => {
    const json = JSON.stringify(data)
    const out = { body: gzipSync(json, { level: 9 }), etag: `"${crypto.createHash('sha1').update(json).digest('hex').slice(0, 16)}"` }
    if (v === version) cache = out
    return out
  }).finally(() => { building = null })
  return building
}

export async function build() {
  const [sources, items, extra] = await Promise.all([
    prisma.sheetSource.findMany({ orderBy: { id: 'asc' } }),
    prisma.sheetItem.findMany({ orderBy: { id: 'asc' } }),
    prisma.sheetProduct.findMany(),
  ])
  return assemble(sources, items, extra)
}
