import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, findByPhoto, loadCatalog, type Catalog, type Deal, type Offer, type Product, type Supplier } from './api'
import { bucket, findProducts, parseQuery, sizeKey } from './search'
import { Icon, Photo, plural, rub, usePopup } from './ui'
import { ProductPanel } from './ProductPanel'
import { SourcesPanel } from './SourcesPanel'
import { ClientMenu, clientBest, clientOffers, NO_MARKUP, PLAIN, savedClient, savedMarkup, type ClientView } from './client'
import { asBase64, usePhotoDrop, type Shot } from './photo'

type Sort = 'match' | 'deal' | 'cheap' | 'costly' | 'new'
const SORTS: Record<Sort, string> = { match: 'Сначала похожие', deal: 'Сначала выгодные', cheap: 'Сначала дешёвые', costly: 'Сначала дорогие', new: 'Сначала новые' }
const LETTERS = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL']
const PAGE = 60

// Плитка: крупная, средняя, мелкая. На телефоне это 2, 3 и 4 в ряд.
type View = 'l' | 'm' | 's' | 'list'
const phone = () => matchMedia('(max-width: 720px)').matches
const VIEWS: [View, string, string][] = [['l', 'grid', 'Крупная плитка'], ['m', 'grid3', 'Средняя плитка'], ['s', 'grid4', 'Мелкая плитка'], ['list', 'list', 'Список']]
function savedView(): View {
  const v = localStorage.getItem('sklad_view') as View
  return VIEWS.some(([k]) => k === v) ? v : phone() ? 'm' : 'l'
}

export interface Row { p: Product; offers: Offer[]; best: Offer; deal: Deal | null; near: boolean }

export function dealText(d: Deal): string {
  if (d.why === 'retail') return `ритейл ${rub(d.ref)}`
  if (d.why === 'others') return `у других от ${rub(d.ref)}`
  if (d.why === 'market') return `рыночная ${rub(d.ref)}`
  return `${d.line} обычно ${rub(d.ref)}`
}

function readUrl() {
  const u = new URLSearchParams(location.search)
  const list = (k: string) => (u.get(k) ?? '').split(',').filter(Boolean)
  return { q: u.get('q') ?? '', sizes: list('size'), brand: u.get('brand') ?? '', supplier: Number(u.get('from')) || 0, deals: u.has('deals'), sort: (u.get('sort') as Sort) in SORTS ? (u.get('sort') as Sort) : null, open: u.get('p') }
}

export function App() {
  const [data, setData] = useState<Catalog | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [f, setF] = useState(readUrl)
  const [limit, setLimit] = useState(PAGE)
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [view, setView] = useState(savedView)
  const input = useRef<HTMLInputElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [shot, setShot] = useState<Shot | null>(null)
  const [client, setClient] = useState(savedClient)
  const [markup, setMarkup] = useState(savedMarkup) // одна на поиск и карточку для истории
  useEffect(() => { localStorage.setItem('sklad_client', JSON.stringify(client)) }, [client])
  useEffect(() => { localStorage.setItem('sklad_markup', JSON.stringify(markup)) }, [markup])

  const load = useCallback(() => {
    setError(null)
    return loadCatalog().then(setData).catch((e) => setError(e instanceof ApiError ? e : new ApiError(0, 'Не удалось загрузить каталог')))
  }, [])
  useEffect(() => { void load() }, [load])
  // Приложение для Mac сообщает, что таблицы обновились в фоне.
  useEffect(() => {
    const again = () => void load()
    addEventListener('sklad:changed', again)
    return () => removeEventListener('sklad:changed', again)
  }, [load])

  // Состояние живёт в адресе: обновление страницы и «назад» ничего не теряют.
  const url = useCallback((s: typeof f) => {
    const u = new URLSearchParams()
    if (s.q.trim()) u.set('q', s.q.trim())
    if (s.sizes.length) u.set('size', s.sizes.join(','))
    if (s.brand) u.set('brand', s.brand)
    if (s.supplier) u.set('from', String(s.supplier))
    if (s.deals) u.set('deals', '1')
    if (s.sort) u.set('sort', s.sort)
    if (s.open) u.set('p', s.open)
    const q = u.toString()
    return `${location.pathname}${q ? `?${q}` : ''}`
  }, [])
  const patch = (p: Partial<typeof f>) => {
    setF((s) => ({ ...s, ...p }))
    if (!('open' in p)) { setLimit(PAGE); if (scrollY > 200) scrollTo({ top: 0 }) }
  }
  useEffect(() => { history.replaceState(history.state, '', url(f)) }, [f, url])
  const open = (key: string) => { history.pushState({ panel: true }, '', url({ ...f, open: key })); patch({ open: key }) }
  const close = () => { if (history.state?.panel) history.back(); else patch({ open: null }) }
  useEffect(() => {
    const onPop = () => setF(readUrl())
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  const searchPhoto = useCallback(async (f: File) => {
    const next: Shot = { url: URL.createObjectURL(f), busy: true, error: '', match: null }
    setShot((old) => { if (old) URL.revokeObjectURL(old.url); return next })
    patch({ q: '', brand: '', deals: false, sort: null, open: null })
    const done = (p: Partial<Shot>) => setShot((s) => (s?.url === next.url ? { ...s, busy: false, ...p } : s))
    try { done({ match: await findByPhoto(await asBase64(f)) }) } catch (e) { done({ error: (e as Error).message }) }
  }, []) // eslint-disable-line
  const dragging = usePhotoDrop(data?.photo ? searchPhoto : null)
  const clearShot = () => { if (shot) URL.revokeObjectURL(shot.url); setShot(null); patch({ sort: null }) }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); input.current?.focus(); input.current?.select() }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const q = useDeferredValue(f.q)
  const query = useMemo(() => parseQuery(q), [q])
  const sizes = useMemo(() => [...new Set([...f.sizes, ...query.sizes])], [f.sizes, query.sizes])

  const found = useMemo(() => {
    if (!data) return { matches: [], loose: false }
    if (!shot) return findProducts(data.products, query.words)
    // По фото: сначала пары с артикулом со снимка, дальше по убыванию сходства.
    const score = new Map(shot.match?.similar.map((m) => [m.k, m.s]))
    for (const k of shot.match?.exact ?? []) score.set(k, 2)
    const { matches, loose } = findProducts(data.products.filter((p) => score.has(p.k)), query.words)
    return { matches: matches.map(({ p }) => ({ p, score: score.get(p.k)! })), loose }
  }, [data, query.words, shot])

  // Всё, кроме размера: по этому набору видно, какие размеры вообще есть.
  const pool = useMemo(() => found.matches.map(({ p, score }) => ({ p, score, offers: f.supplier ? p.o.filter((o) => o.s === f.supplier) : p.o }))
    .filter(({ p, offers }) => offers.length && (!f.brand || (p.b ?? 'Другое') === f.brand) && (!f.deals || (p.d && (!f.supplier || p.o[p.d.o].s === f.supplier)))), [found, f.supplier, f.brand, f.deals])

  const sizeRow = useMemo(() => {
    const eu = new Set<string>()
    const letters = new Set<string>()
    for (const p of data?.products ?? []) for (const o of p.o) {
      if (o.e !== null) { if (o.e >= 35.4 && o.e < 49) eu.add(bucket(o.e)) } else if (LETTERS.includes(o.z)) letters.add(o.z)
    }
    return [...[...eu].sort((a, b) => Number(a) - Number(b)), ...LETTERS.filter((l) => letters.has(l))]
  }, [data])
  const inPool = useMemo(() => new Set(pool.flatMap(({ offers }) => offers.map(sizeKey))), [pool])

  const sort: Sort = (f.sort === 'match' && !shot ? null : f.sort) ?? (shot ? 'match' : query.words.length || sizes.length ? 'cheap' : 'deal')
  const rows = useMemo(() => {
    const out: (Row & { score: number })[] = []
    for (const { p, offers, score } of pool) {
      const fit = sizes.length ? offers.filter((o) => sizes.includes(sizeKey(o))) : offers
      if (!fit.length) continue
      const shown = client.on ? clientOffers(fit, client, markup) : fit
      const best = client.on ? clientBest(shown) : fit.reduce((a, b) => ((b.p ?? 1e9) < (a.p ?? 1e9) || (b.p === a.p && !b.n && a.n) ? b : a))
      const dealOffer = p.d && p.o[p.d.o]
      out.push({ p, offers: shown, best, deal: p.d && dealOffer && fit.includes(dealOffer) ? p.d : null, near: false, score })
    }
    const price = (r: Row) => r.best.p ?? Infinity
    if (sort === 'match') return out.sort((a, b) => b.score - a.score)
    const by: Record<Exclude<Sort, 'match'>, (a: Row, b: Row) => number> = {
      cheap: (a, b) => price(a) - price(b),
      costly: (a, b) => (b.best.p ?? -1) - (a.best.p ?? -1),
      new: (a, b) => Math.max(...b.offers.map((o) => o.t)) - Math.max(...a.offers.map((o) => o.t)) || price(a) - price(b),
      deal: (a, b) => weight(b) - weight(a) || price(a) - price(b),
    }
    return out.sort((a, b) => by[sort](a, b) || 0)
  }, [pool, sizes, sort, client, markup])

  const brands = useMemo(() => count((data?.products ?? []).map((p) => p.b ?? 'Другое')), [data])
  const suppliers = useMemo(() => new Map((data?.sources ?? []).map((s) => [s.id, s])), [data])
  const opened = f.open ? data?.products.find((p) => p.k === f.open) ?? null : null

  useEffect(() => {
    const el = end.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setLimit((l) => l + PAGE) }, { rootMargin: '900px' })
    io.observe(el)
    return () => io.disconnect()
  }, [rows, limit, view])

  const toggleSize = (s: string) => {
    if (query.sizes.includes(s)) { // размер набран текстом — убираем его из строки
      patch({ q: f.q.split(/\s+/).filter((t) => !parseQuery(t).sizes.includes(s)).join(' '), sizes: f.sizes.filter((x) => x !== s) })
    } else patch({ sizes: f.sizes.includes(s) ? f.sizes.filter((x) => x !== s) : [...f.sizes, s] })
  }
  const setMode = (v: View) => { setView(v); localStorage.setItem('sklad_view', v) }
  const reset = () => { setShot(null); patch({ q: '', sizes: [], brand: '', supplier: 0, deals: false, sort: null }) }
  const resetAll = () => { reset(); setClient(PLAIN); setMarkup(NO_MARKUP) }

  if (error && !data) return <Gate error={error} retry={load} />

  const filtered = shot || f.q || f.sizes.length || f.brand || f.supplier || f.deals || f.sort
  return (
    <>
      <header className="top">
        <div className="bar">
          {shot && <span className="shot"><img src={shot.url} alt="Фото для поиска" /><button className="icon" onClick={clearShot} aria-label="Убрать фото"><Icon name="close" /></button></span>}
          <label className="search">
            <span className="sr">Поиск</span>
            <input
              ref={input} type="text" inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} autoFocus={matchMedia('(hover: hover)').matches}
              placeholder={shot ? 'Уточнить: размер, модель' : 'Модель, артикул, размер'} value={f.q} onChange={(e) => patch({ q: e.target.value })}
              // iPhone подкручивает страницу к полю, хотя шапка закреплена: она пропадала и съезжала сверху заново.
              onMouseDown={(e) => { if (document.activeElement !== e.currentTarget && matchMedia('(hover: none)').matches) { e.preventDefault(); e.currentTarget.focus({ preventScroll: true }) } }}
              onKeyDown={(e) => { if (e.key === 'Escape') patch({ q: '' }); if (e.key === 'Enter') e.currentTarget.blur() }}
            />
          </label>
          {f.q && <button className="icon" onClick={() => { patch({ q: '' }); input.current?.focus({ preventScroll: true }) }} aria-label="Очистить поиск"><Icon name="close" /></button>}
          <button className="icon" disabled={!filtered && !client.on} onClick={resetAll} aria-label="Сбросить поиск, фильтры и вид для клиента" title="Сбросить всё"><Icon name="reset" size={20} /></button>
          {data?.photo && <>
            <button className="link" onClick={() => file.current?.click()} aria-label="Найти по фото" title="Или перетащи фото в окно, или вставь ⌘V"><Icon name="photo" size={20} /><span className="wide">По фото</span></button>
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void searchPhoto(f) }} />
          </>}
          <button className="link" onClick={() => setSourcesOpen(true)}>Таблицы</button>
        </div>
        <SizeRow sizes={sizeRow} chosen={sizes} available={inPool} onToggle={toggleSize} />
      </header>

      <main>
        <div className="tools">
          <p className="count" role="status">{!data ? 'Загружаю' : shot?.busy ? 'Ищу по фото' : rows.length ? plural(rows.length, 'модель', 'модели', 'моделей') : ''}</p>
          <div className="filters">
          <button className="toggle" aria-pressed={f.deals} onClick={() => patch({ deals: !f.deals })}>Выгодные</button>
          <Select label="Бренд" value={f.brand} onChange={(v) => patch({ brand: v })} options={[['', 'Бренд'], ...brands.map(([b, n]): [string, string] => [b, `${b} (${n})`])]} />
          {client.on && !client.sellers ? f.supplier > 0 && <button className="toggle" aria-pressed onClick={() => patch({ supplier: 0 })} title="Показать всех">Один продавец</button>
            : <Select label="Продавец" value={String(f.supplier || '')} onChange={(v) => patch({ supplier: Number(v) })} options={[['', 'Продавец'], ...(data?.sources ?? []).map((s): [string, string] => [String(s.id), s.name])]} />}
          <Select label="Порядок" value={sort} onChange={(v) => patch({ sort: v as Sort })} options={Object.entries(SORTS).filter(([k]) => k !== 'match' || shot)} quiet />
          </div>
          <ClientMenu view={client} markup={markup} onView={setClient} onMarkup={setMarkup} />
          <ViewMenu view={view} onView={setMode} />
        </div>

        {shot && !shot.busy && <p className="hint" role="status">{shotText(shot)}</p>}
        {found.loose && !shot && rows.length > 0 && <p className="hint">Точного совпадения нет. Ближайшее по запросу «{f.q.trim()}»:</p>}

        {!data || shot?.busy ? <Skeleton view={view} /> : data.products.length === 0 ? (
          <Empty title="Здесь появится наличие" text="Добавь ссылки на таблицы продавцов. Модели, размеры, цены и фото загрузятся сами."><button className="solid" onClick={() => setSourcesOpen(true)}>Добавить таблицы</button></Empty>
        ) : shot?.error ? null : rows.length === 0 ? (
          pool.length > 0 && sizes.length > 0 ? (
            <Empty title={`Нет в размере ${sizes.join(', ')}`} text={`В других размерах есть ${plural(pool.length, 'модель', 'модели', 'моделей')}: ${sizeRow.filter((s) => inPool.has(s)).join(', ') || 'размер в таблице не указан'}.`}>
              <button className="solid" onClick={() => patch({ sizes: [], q: f.q.split(/\s+/).filter((t) => !parseQuery(t).sizes.length).join(' ') })}>Показать все размеры</button>
            </Empty>
          ) : (
            <Empty title="Ничего не нашлось" text="Проверь артикул или попробуй короче: только модель, без расцветки."><button className="solid" onClick={resetAll}>Сбросить всё</button></Empty>
          )
        ) : view !== 'list' ? (
          <ul className={`grid ${view}`}>{rows.slice(0, limit).map((r, i) => <Card key={r.p.k} r={r} client={client} suppliers={suppliers} exact={sizes.length > 0} eager={i < 8} onOpen={open} />)}</ul>
        ) : (
          <ul className="list">{rows.slice(0, limit).map((r) => <Line key={r.p.k} r={r} client={client} suppliers={suppliers} exact={sizes.length > 0} onOpen={open} />)}</ul>
        )}
        {rows.length > limit && <div ref={end} className="end" />}
        {filtered && rows.length > 0 && rows.length <= limit && <button className="link reset" onClick={reset}>Сбросить фильтры</button>}
      </main>

      {opened && <ProductPanel key={opened.k} p={opened} client={client} markup={markup} setMarkup={setMarkup} suppliers={suppliers} sizes={sizes} onClose={close} onSaved={load} />}
      {sourcesOpen && <SourcesPanel onClose={() => setSourcesOpen(false)} onChanged={load} />}
      {dragging && <div className="drop"><p>Отпусти фото, найду такую же пару</p></div>}
    </>
  )
}

function shotText({ match, error }: Shot): string {
  if (error) return `Не получилось найти по фото: ${error}.`
  if (match?.exact.length) return 'Артикул на фото прочитал, эта пара первая. Дальше похожие.'
  if (match?.sku) return `На фото артикул ${match.sku}, такой пары сейчас ни у кого нет. Вот похожие.`
  return 'Самые похожие сверху. Расцветку сверь глазами, близкие могу перепутать.'
}

const weight = (r: Row) => (r.deal ? r.deal.pct + (r.deal.why === 'line' ? 0 : 100) : 0)

function count(items: string[]): [string, number][] {
  const m = new Map<string, number>()
  for (const i of items) m.set(i, (m.get(i) ?? 0) + 1)
  return [...m].sort((a, b) => (a[0] === 'Другое' ? 1 : b[0] === 'Другое' ? -1 : b[1] - a[1]))
}

function SizeRow({ sizes, chosen, available, onToggle }: { sizes: string[]; chosen: string[]; available: Set<string>; onToggle: (s: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const first = chosen[0]
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (el && ref.current) ref.current.scrollTo({ left: el.offsetLeft - ref.current.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' })
  }, [first])
  return (
    <div className="sizes" ref={ref} role="group" aria-label="Размер EU">
      {sizes.map((s) => <button key={s} aria-pressed={chosen.includes(s)} className={available.has(s) ? undefined : 'off'} onClick={() => onToggle(s)}><span>{s}</span></button>)}
    </div>
  )
}

function Select({ label, value, options, onChange, quiet }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void; quiet?: boolean }) {
  return (
    <label className={value && !quiet ? 'select on' : 'select'}>
      <span className="sr">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
      <Icon name="chevron" size={14} />
    </label>
  )
}

// Цена, у кого, сколько ещё продавцов — то, ради чего смотрят на карточку.
function price(r: Row, exact: boolean): string {
  if (!r.best.p) return 'Цена по запросу'
  const varies = r.offers.some((o) => o.p && o.p !== r.best.p)
  return `${!exact && varies ? 'от ' : ''}${rub(r.best.p)}`
}
function who(r: Row, suppliers: Map<number, Supplier>): string {
  const others = new Set(r.offers.map((o) => o.s)).size - 1
  return `${suppliers.get(r.best.s)?.name ?? ''}${others > 0 ? ` и ещё ${others}` : ''}`
}
function range(offers: Offer[]): string {
  const eu = offers.filter((o) => o.e !== null)
  if (!eu.length) return [...new Set(offers.map((o) => o.z))].filter((z) => z !== '—' && z !== 'OS').join(', ')
  const a = eu.reduce((x, y) => (y.e! < x.e! ? y : x)).z
  const b = eu.reduce((x, y) => (y.e! > x.e! ? y : x)).z
  return a === b ? a : `${a}–${b}`
}

type ItemProps = { r: Row; client: ClientView; suppliers: Map<number, Supplier>; exact: boolean; onOpen: (k: string) => void }

function Card({ r, client, suppliers, exact, eager, onOpen }: ItemProps & { eager: boolean }) {
  const about = [range(r.offers), client.on && r.best.n].filter(Boolean).join(' · ')
  const sellers = (!client.on || client.sellers) && who(r, suppliers)
  return (
    <li>
      <button className="card" onClick={() => onOpen(r.p.k)}>
        <span className="tile">
          <Photo src={r.p.p} width={r.p.ps} alt="" sku={client.on && !client.sku ? null : r.p.sku} eager={eager} />
          {r.deal && !client.on && <span className="pct">−{r.deal.pct}%</span>}
        </span>
        <span className="name">{r.p.n}</span>
        {(!client.on || client.prices) && <span className={r.best.p ? 'price' : 'price asks'}>{r.best.p ? price(r, exact) : <><span className="long">Цена </span>по запросу</>}{r.best.m && <i> рыночная</i>}</span>}
        {r.deal && !client.on && <span className="meta deal">{dealText(r.deal)}</span>}
        {client.on && client.sku && r.p.sku && r.p.p && <span className="meta sku">{r.p.sku}</span>}
        <span className="meta">{about}{sellers && <span className={client.on ? undefined : 'who'}>{about && ' · '}{sellers}</span>}</span>
      </button>
    </li>
  )
}

function Line({ r, client, suppliers, exact, onOpen }: ItemProps) {
  const sizes = [...new Set(r.offers.map((o) => o.z))].filter((z) => z !== '—')
  return (
    <li>
      <button className="line" onClick={() => onOpen(r.p.k)}>
        <span className="tile"><Photo src={r.p.p} width={r.p.ps} alt="" sku={null} /></span>
        <span className="line-name"><span className="name">{r.p.n}</span>{(!client.on || client.sku) && <span className="meta">{r.p.sku}</span>}</span>
        <span className="line-sizes">{sizes.join('  ')}</span>
        <span className="line-who">{(!client.on || client.sellers) && who(r, suppliers)}</span>
        <span className="line-price">{(!client.on || client.prices) && <span className="price">{price(r, exact)}</span>}<span className="meta">{client.on ? r.best.n : r.deal ? `−${r.deal.pct}%, ${dealText(r.deal)}` : r.best.m ? 'рыночная' : ''}</span></span>
      </button>
    </li>
  )
}

function ViewMenu({ view, onView }: { view: View; onView: (v: View) => void }) {
  const { open, setOpen, box, button } = usePopup()
  const [, icon, name] = VIEWS.find(([v]) => v === view)!
  return (
    <div className="views" ref={box}>
      <button ref={button} className="icon" aria-expanded={open} aria-controls="view-menu" aria-label={`Вид: ${name.toLowerCase()}`} title="Вид" onClick={() => setOpen(!open)}><Icon name={icon} /></button>
      {open && (
        <div className="view-menu" id="view-menu" role="group" aria-label="Вид">
          {VIEWS.map(([v, i, t], n) => <button key={v} aria-pressed={v === view} onClick={() => { onView(v); setOpen(false); button.current?.focus() }}><Icon name={i} />{t}{v !== 'list' && phone() && <i>{n + 2} в ряд</i>}</button>)}
        </div>
      )}
    </div>
  )
}

function Skeleton({ view }: { view: View }) {
  return <ul className={`grid ${view === 'list' ? 'l' : view}`} aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <li key={i} className="ghost"><span className="tile" /><span /><span /></li>)}</ul>
}

function Empty({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return <section className="empty"><h1>{title}</h1><p>{text}</p>{children}</section>
}

function Gate({ error, retry }: { error: ApiError; retry: () => void }) {
  if (error.status === 401) return <div className="gate"><Empty title="Наличие" text="Закрытый раздел. Войди своим аккаунтом ВКонтакте."><a className="solid" href="/api/auth/vk/login?to=sklad">Войти через ВКонтакте</a></Empty></div>
  if (error.status === 403) return <div className="gate"><Empty title="Нет доступа" text="Этот раздел открыт только владельцу. Если это ты, добавь свой ID из профиля в ADMIN_VK_IDS на сервере."><a className="solid" href="/profile">Открыть профиль</a></Empty></div>
  return <div className="gate"><Empty title="Каталог не загрузился" text={`${error.message}. Попробуй ещё раз.`}><button className="solid" onClick={retry}>Повторить</button></Empty></div>
}
