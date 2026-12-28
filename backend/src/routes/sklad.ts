import type { FastifyInstance } from 'fastify'
import { gunzipSync } from 'node:zlib'
import type { Prisma } from '@prisma/client'
import { prisma } from '../db'
import { currentVkId, isAdminVkId } from './listings'
import { getIndex, dropIndex } from '../sheets/catalog'
import { findMissingPhotos } from '../sheets/photos'
import { busy, enqueue, inspect, parseLink, pickTabs, startSchedule, syncSource, withWorkbook, type Tab } from '../sheets/sync'

// «Наличие» (/sklad): поиск по таблицам поставщиков. Только для владельца —
// здесь чужие цены и контакты.
export async function skladRoutes(app: FastifyInstance) {
  app.addHook('onRequest', async (req, reply) => {
    const vkId = currentVkId(req)
    if (!vkId) return reply.code(401).send({ error: 'нужен вход' })
    if (!isAdminVkId(vkId)) return reply.code(403).send({ error: 'нет доступа' })
  })

  if (process.env.NODE_ENV === 'production') app.addHook('onClose', (() => { const stop = startSchedule(); return async () => stop() })())

  app.get('/api/sklad', async (req, reply) => {
    const { body, etag } = await getIndex()
    reply.header('cache-control', 'private, no-cache').header('etag', etag).header('vary', 'accept-encoding')
    if (req.headers['if-none-match'] === etag) return reply.code(304).send()
    reply.type('application/json; charset=utf-8')
    if (!/gzip/.test(String(req.headers['accept-encoding']))) return reply.send(gunzipSync(body))
    return reply.header('content-encoding', 'gzip').send(body)
  })

  app.get('/api/sklad/sources', async () => {
    const rows = await prisma.sheetSource.findMany({ orderBy: { id: 'asc' }, include: { _count: { select: { items: true } } } })
    return { sources: rows.map(({ _count, hash: _h, ...s }) => ({ ...s, items: _count.items, busy: busy.has(s.id) })) }
  })

  // Можно вставить сразу пачку ссылок.
  app.post<{ Body: { links?: string } }>('/api/sklad/sources', async (req, reply) => {
    const links = [...new Set(String(req.body?.links ?? '').match(/https?:\/\/docs\.google\.com\/spreadsheets\/[^\s]+/g) ?? [])].slice(0, 20)
    if (!links.length) return reply.code(400).send({ error: 'здесь нет ссылок на Google Таблицы' })
    const results: { link: string; ok: boolean; message: string }[] = []
    for (const link of links) {
      const ref = parseLink(link)
      if (!ref) { results.push({ link, ok: false, message: 'это не ссылка на таблицу' }); continue }
      if (await prisma.sheetSource.findUnique({ where: { sheetId: ref.sheetId } })) { results.push({ link, ok: false, message: 'уже добавлена' }); continue }
      try {
        const { title, tabs } = await inspect(ref.sheetId)
        const count = await withWorkbook(ref.sheetId, async (wb) => {
          const picked = await pickTabs(wb, tabs, ref.gid)
          if (!picked.length) throw new Error('не нашёл вкладку с товарами')
          const source = await prisma.sheetSource.create({ data: { name: title, sheetId: ref.sheetId, tabs: picked as unknown as Prisma.InputJsonValue } })
          await syncSource(source, { force: true, wb })
          return prisma.sheetItem.count({ where: { sourceId: source.id } })
        })
        results.push({ link, ok: true, message: `${title}: ${count} позиций` })
      } catch (e) {
        results.push({ link, ok: false, message: e instanceof Error ? e.message : 'не получилось загрузить' })
      }
    }
    if (results.some((r) => r.ok)) void findMissingPhotos().catch((e) => app.log.warn(e, 'поиск фото'))
    return { results }
  })

  app.get<{ Params: { id: string } }>('/api/sklad/sources/:id/tabs', async (req, reply) => {
    const s = await prisma.sheetSource.findUnique({ where: { id: Number(req.params.id) } })
    if (!s) return reply.code(404).send({ error: 'таблица не найдена' })
    try { return { tabs: (await inspect(s.sheetId)).tabs } } catch (e) { return reply.code(502).send({ error: e instanceof Error ? e.message : 'Google не ответил' }) }
  })

  app.patch<{ Params: { id: string }; Body: { name?: string; contact?: string | null; inStock?: boolean; tabs?: Tab[]; skip?: string[] } }>('/api/sklad/sources/:id', async (req, reply) => {
    const id = Number(req.params.id)
    const b = req.body ?? {}
    const data: Prisma.SheetSourceUpdateInput = {}
    if (typeof b.name === 'string' && b.name.trim()) data.name = b.name.trim().slice(0, 80)
    if (b.contact !== undefined) {
      const c = (b.contact ?? '').trim()
      const url = !c ? null : /^https?:\/\//i.test(c) ? c : /^@/.test(c) ? `https://t.me/${c.slice(1)}` : `https://${c}`
      if (url && !/^https?:\/\/[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(url)) return reply.code(400).send({ error: 'нужна ссылка: vk.com/… или @ник в Telegram' })
      data.contact = url
    }
    if (typeof b.inStock === 'boolean') data.inStock = b.inStock
    if (Array.isArray(b.skip)) data.skip = b.skip.map((s) => String(s).trim()).filter(Boolean).slice(0, 200)
    if (Array.isArray(b.tabs)) data.tabs = b.tabs.filter((t) => /^\d+$/.test(String(t?.gid))).map((t) => ({ gid: String(t.gid), name: String(t.name) }))
    if (!(await prisma.sheetSource.updateMany({ where: { id }, data: data as Prisma.SheetSourceUpdateManyMutationInput })).count) return reply.code(404).send({ error: 'таблица не найдена' })
    dropIndex()
    if (b.tabs || b.skip) enqueue(id, true)
    return { ok: true }
  })

  app.delete<{ Params: { id: string } }>('/api/sklad/sources/:id', async (req) => {
    await prisma.sheetSource.deleteMany({ where: { id: Number(req.params.id) } })
    dropIndex()
    return { ok: true }
  })

  app.post<{ Params: { id: string } }>('/api/sklad/sources/:id/sync', async (req) => { enqueue(Number(req.params.id)); return { ok: true } })

  app.patch<{ Params: { key: string }; Body: { retail?: number | null } }>('/api/sklad/products/:key', async (req, reply) => {
    const retail = req.body?.retail ?? null
    if (retail !== null && !(Number.isInteger(retail) && retail >= 100 && retail < 100_000_000)) return reply.code(400).send({ error: 'цена должна быть числом в рублях' })
    await prisma.sheetProduct.upsert({ where: { key: req.params.key }, create: { key: req.params.key, retail }, update: { retail } })
    dropIndex()
    return { ok: true }
  })
}
