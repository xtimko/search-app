// Всё хранится только в этом телефоне: таблицы — в IndexedDB, фото — в Cache Storage.

const PHOTOS = 'photos' // то же имя в sw.js

function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open('sklad', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
}
let db: Promise<IDBDatabase> | null = null
const base = () => (db ??= open())

export async function load(): Promise<string> {
  const d = await base()
  return new Promise((ok, no) => {
    const r = d.transaction('kv').objectStore('kv').get('data')
    r.onsuccess = () => ok(r.result ?? '')
    r.onerror = () => no(r.error)
  })
}
export async function save(text: string): Promise<void> {
  const d = await base()
  return new Promise((ok, no) => {
    const t = d.transaction('kv', 'readwrite')
    t.objectStore('kv').put(text, 'data')
    t.oncomplete = () => ok()
    t.onerror = t.onabort = () => no(t.error)
  })
}

// Файл с Mac — обычный zip: data.json и папка photos.
async function unzip(file: Blob): Promise<Map<string, () => Promise<Blob>>> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const v = new DataView(bytes.buffer)
  let end = bytes.length - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('это не файл из приложения на Mac')
  const out = new Map<string, () => Promise<Blob>>()
  let at = v.getUint32(end + 16, true)
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const method = v.getUint16(at + 10, true)
    const size = v.getUint32(at + 20, true)
    const name = v.getUint16(at + 28, true)
    const local = v.getUint32(at + 42, true)
    const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    out.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), () => {
      const raw = new Blob([bytes.subarray(from, from + size)])
      return method === 0 ? Promise.resolve(raw) : new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob()
    })
    at += 46 + name + v.getUint16(at + 30, true) + v.getUint16(at + 32, true)
  }
  return out
}

const TYPES: Record<string, string> = { jpg: 'image/jpeg', webp: 'image/webp', png: 'image/png' }

/** Заменяет всё содержимое телефона содержимым файла. Данные пишем последними: оборвётся — останется прежнее. */
export async function importFile(file: Blob): Promise<void> {
  const files = await unzip(file)
  const text = await (await files.get('data.json')?.())?.text()
  let ok = false
  try { const d = JSON.parse(text ?? ''); ok = Array.isArray(d.sources) && Array.isArray(d.items) && typeof d.products === 'object' } catch { /* ниже */ }
  if (!text || !ok) throw new Error('это не файл из приложения на Mac')
  const cache = await caches.open(PHOTOS)
  const fresh = [...files].filter(([n]) => /^photos\/[\w-]+\.(jpg|webp|png)$/.test(n))
  for (let i = 0; i < fresh.length; i += 24) {
    await Promise.all(fresh.slice(i, i + 24).map(async ([n, read]) => cache.put(`${location.origin}/${n}`, new Response(await read(), { headers: { 'content-type': TYPES[n.split('.').pop()!] } }))))
  }
  await save(text)
  const keep = new Set(fresh.map(([n]) => `${location.origin}/${n}`))
  await Promise.all((await cache.keys()).filter((r) => !keep.has(r.url)).map((r) => cache.delete(r)))
}
