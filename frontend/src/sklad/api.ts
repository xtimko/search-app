export interface Offer { s: number; z: string; e: number | null; a?: 1; p: number | null; m?: 1; q: number; n?: string; l?: string; t: number } // l — где забрать
export interface Deal { o: number; pct: number; why: 'retail' | 'others' | 'market' | 'line'; ref: number; line?: string }
export interface Product {
  k: string; n: string; b: string | null; c: 'shoes' | 'other'; g: string | null; sku: string | null
  w: string; p: string | null; ps: number; r: number | null; o: Offer[]; d?: Deal
}
export interface Supplier { id: number; name: string; contact: string | null; url: string; checkedAt: string | null; changedAt: string | null }
export interface Catalog { sources: Supplier[]; products: Product[]; photo?: boolean } // photo — доступен поиск по фото (приложение для Mac)
export interface PhotoMatch { exact: string[]; sku: string | null; similar: { k: string; s: number }[] }

export interface Tab { gid: string; name: string }
export interface Source {
  id: number; name: string; contact: string | null; sheetId: string; tabs: Tab[]; inStock: boolean; skip: string[]
  checkedAt: string | null; changedAt: string | null; error: string | null; items: number; busy: boolean
  place?: string | null // откуда забирать; веб-версия адреса не хранит и поле не присылает
}

export class ApiError extends Error { constructor(public status: number, message: string) { super(message) } }

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/sklad${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
  } catch { throw new ApiError(0, 'Нет связи с сервером') }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Ошибка ${res.status}`)
  return data
}

export const loadCatalog = () => call<Catalog>('')
export const loadSources = () => call<{ sources: Source[] }>('/sources').then((r) => r.sources)
export const addSources = (links: string) => call<{ results: { link: string; ok: boolean; message: string }[] }>('/sources', 'POST', { links }).then((r) => r.results)
export const patchSource = (id: number, body: Partial<Pick<Source, 'name' | 'contact' | 'place' | 'inStock' | 'tabs'>>) => call(`/sources/${id}`, 'PATCH', body)
export const removeSource = (id: number) => call(`/sources/${id}`, 'DELETE')
export const syncSource = (id: number) => call(`/sources/${id}/sync`, 'POST', {})
export const loadTabs = (id: number) => call<{ tabs: Tab[] }>(`/sources/${id}/tabs`).then((r) => r.tabs)
export const setRetail = (key: string, retail: number | null) => call(`/products/${encodeURIComponent(key)}`, 'PATCH', { retail })
export const findByPhoto = (image: string) => call<PhotoMatch>('/photo', 'POST', { image })
