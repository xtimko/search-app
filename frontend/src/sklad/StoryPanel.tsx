import { useEffect, useMemo, useRef, useState } from 'react'
import type { Deal, Offer, Product, Supplier } from './api'
import { sizeKey } from './search'
import { bestPerSize, canAirdrop, cheap, drawStory, exportStory, H, offerId, oneSize, statusOf, W, withMarkup, type Markup } from './story'
import { Drawer, Icon, rub } from './ui'

const READY = 'В наличии в Москве'
const dealRef = (d: Deal) => `${d.why === 'retail' ? 'Ритейл' : d.why === 'market' ? 'Рыночная' : d.why === 'line' ? `${d.line} обычно` : 'У других от'} ${rub(d.ref)}`
const digits = (s: string) => Number(s.replace(/\D/g, '')) || 0

function savedMarkup(): Markup {
  try {
    const m = JSON.parse(localStorage.getItem('sklad_markup') ?? '')
    if (m.value >= 0 && (m.unit === 'rub' || m.unit === 'pct')) return m
  } catch { /* ещё не задавали */ }
  return { value: 0, unit: 'rub' }
}

export function StoryPanel({ p: current, suppliers, sizes, onBack }: { p: Product; suppliers: Map<number, Supplier>; sizes: string[]; onBack: () => void }) {
  const [p] = useState(current) // таблицы могут обновиться в фоне, а карточка уже размечена
  const best = useMemo(() => bestPerSize(p), [p])
  const start = () => {
    const asked = best.filter((o) => sizes.includes(sizeKey(o)))
    return asked.length ? asked : cheap(best)
  }
  const ids = (list: Offer[]) => new Set(list.map(offerId))

  const [chosen, setChosen] = useState(() => ids(start()))
  const [manual, setManual] = useState<Record<string, string>>({}) // цены, вписанные руками
  const [markup, setMarkup] = useState(savedMarkup)
  const [title, setTitle] = useState(p.n)
  const [sku, setSku] = useState(p.sku ?? '')
  const [ready, setReady] = useState(() => localStorage.getItem('sklad_ready') ?? READY)
  const [ownStatus, setOwnStatus] = useState<string | null>(null)
  const [ownDrop, setOwnDrop] = useState<boolean | null>(null)
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null)
  const [note, setNote] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const first = useRef<HTMLInputElement>(null)

  useEffect(() => first.current?.focus(), []) // окно само ставит фокус на «Закрыть»

  useEffect(() => { localStorage.setItem('sklad_markup', JSON.stringify(markup)) }, [markup])
  const setSrc = (src: string) => {
    const img = new Image()
    img.onload = () => { setPhoto(img); setNote('') }
    img.onerror = () => setNote('Фото не открылось, попробуй другое.')
    img.src = src
  }
  useEffect(() => { if (p.p) setSrc(p.p) }, [p]) // eslint-disable-line
  const ownPhoto = (list: FileList | null | undefined) => { const f = list?.[0]; if (f) setSrc(URL.createObjectURL(f)) }

  const priceOf = (o: Offer) => { const own = manual[offerId(o)]; return own !== undefined ? digits(own) || null : withMarkup(o.p, markup) }
  const picked = p.o.filter((o) => chosen.has(offerId(o)))
  const rows = picked.map((o) => ({ size: o.z, price: priceOf(o) }))
  // Закупка на карточке клиента — то, что легче всего не заметить.
  const bare = picked.filter((o) => { const price = priceOf(o); return o.p && price !== null && price <= o.p }).length

  const status = ownStatus ?? statusOf(picked, ready)
  const moving = picked.some((o) => o.n === 'в пути')
  // Надпись для наличия запоминается, для пар в пути — только на эту карточку.
  const editStatus = (v: string) => { if (moving) setOwnStatus(v); else { setOwnStatus(null); setReady(v); localStorage.setItem('sklad_ready', v) } }

  // Стрелка вниз — обещание выгоды: сама включается, только если цена с наценкой ниже ориентира.
  const low = Math.min(...rows.map((x) => x.price ?? Infinity))
  const good = p.d ? low < p.d.ref : false
  const drop = ownDrop ?? good

  const drawKey = JSON.stringify([title, sku, status, rows, drop])
  useEffect(() => {
    let live = true
    void drawStory(canvas.current!, { title: title.trim(), sku: sku.trim(), status: status.trim(), rows, drop, photo }, () => live)
    return () => { live = false }
  }, [drawKey, photo]) // eslint-disable-line

  const toggle = (o: Offer) => setChosen((old) => {
    const next = new Set(old)
    if (next.delete(offerId(o))) return next
    for (const x of p.o) if (x.z === o.z) next.delete(offerId(x)) // у размера на карточке одна цена
    return next.add(offerId(o))
  })

  const send = async (action: 'save' | 'copy' | 'airdrop') => {
    setNote('')
    try {
      const done = await exportStory(canvas.current!, action, title)
      if (done && action !== 'airdrop') setNote(action === 'save' ? 'Картинка сохранена.' : 'Картинка скопирована, вставь её в чат или редактор.')
    } catch (e) { setNote(`Не получилось: ${(e as Error).message}`) }
  }

  const groups = new Map<string, Offer[]>()
  for (const o of p.o) groups.set(o.z, [...(groups.get(o.z) ?? []), o])

  return (
    <Drawer label={`Карточка для истории: ${p.n}`} onClose={onBack} wide>
      <div className="story"
        onDragOver={(e) => { e.preventDefault(); e.stopPropagation() }}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); ownPhoto(e.dataTransfer.files) }}
        onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); e.stopPropagation(); ownPhoto(e.clipboardData.files) } }}>
        <div className="story-view">
          <canvas ref={canvas} width={W} height={H} role="img" aria-label="Так карточка будет выглядеть в истории" />
        </div>

        <div className="story-form">
          <div className="story-head"><button className="link" onClick={onBack}>Назад к модели</button></div>

          <fieldset className="markup">
            <legend>Наценка</legend>
            <label><span className="sr">Размер наценки</span><input ref={first} inputMode="numeric" placeholder="0" value={markup.value ? markup.value.toLocaleString('ru-RU') : ''} onChange={(e) => setMarkup({ ...markup, value: digits(e.target.value) })} /></label>
            {(['rub', 'pct'] as const).map((u) => <button key={u} className="toggle" aria-pressed={markup.unit === u} aria-label={u === 'rub' ? 'в рублях' : 'в процентах'} onClick={() => { if (u !== markup.unit) setMarkup({ value: 0, unit: u }); first.current?.focus() }}>{u === 'rub' ? '₽' : '%'}</button>)}
          </fieldset>
          <p className={bare ? 'story-warn' : 'meta'} role="status">{bare ? 'Клиент увидит закупочную цену. Укажи наценку или впиши цену в строке.' : 'Цена округляется до сотен вверх. Любую можно вписать руками.'}</p>

          <div className="story-pick">
            <h3>Что показать</h3>
            <button className="link" onClick={() => setChosen(ids(cheap(best)))}>Дешёвые</button>
            <button className="link" onClick={() => setChosen(ids(best))}>Все размеры</button>
            <button className="link" onClick={() => setChosen(new Set())}>Снять</button>
          </div>
          <table className="offers story-offers">
            <thead className="sr"><tr><th>Размер</th><th>Закупка</th><th>Цена на карточке</th></tr></thead>
            {[...groups].map(([z, list]) => (
              <tbody key={z}>
                {[...list].sort((a, b) => (a.p ?? 1e9) - (b.p ?? 1e9)).map((o) => {
                  const id = offerId(o)
                  const on = chosen.has(id)
                  const price = priceOf(o)
                  const shop = suppliers.get(o.s)?.name
                  return (
                    <tr key={id}>
                      <th scope="row"><label className="check"><input type="checkbox" checked={on} onChange={() => toggle(o)} aria-label={`${oneSize(z) ? 'Без размера' : `Размер ${z}`}, ${shop}, ${o.p ? rub(o.p) : 'цена по запросу'}`} />{oneSize(z) ? 'OS' : z}</label></th>
                      <td>{o.p ? rub(o.p) : 'по запросу'}<span className="meta">{[shop, o.m && 'рыночная цена', o.n, o.l].filter(Boolean).join(', ')}</span></td>
                      <td>{on && <>
                        <input inputMode="numeric" aria-label={`Цена на карточке, размер ${z}`} placeholder="уточняйте" value={manual[id] ?? (price ? price.toLocaleString('ru-RU') : '')}
                          onChange={(e) => setManual({ ...manual, [id]: e.target.value.replace(/[^\d\s]/g, '') })}
                          onBlur={() => setManual(({ [id]: v, ...rest }) => (v && digits(v) ? { ...rest, [id]: digits(v).toLocaleString('ru-RU') } : rest))} />
                        {o.p && price !== null && price !== o.p && <span className="meta">{price > o.p ? '+' : '−'}{rub(Math.abs(price - o.p))}</span>}
                      </>}</td>
                    </tr>
                  )
                })}
              </tbody>
            ))}
          </table>

          <label className="check story-drop"><input type="checkbox" checked={drop} onChange={(e) => setOwnDrop(e.target.checked)} />Стрелка «выгодно» у цены</label>
          <p className="meta">{p.d ? `${dealRef(p.d)}, у тебя ${Number.isFinite(low) ? `от ${rub(low)}` : 'цена не указана'}` : 'Сравнить не с чем: цены других продавцов на эту пару нет.'}</p>

          <div className="story-text">
            <label>Название<textarea rows={2} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label>Наличие<textarea rows={1} value={status} onChange={(e) => editStatus(e.target.value)} />{moving && <span className="meta">Среди выбранного есть пары в пути, поэтому «в наличии» не пишу.</span>}</label>
            <label>Артикул<textarea rows={1} value={sku} onChange={(e) => setSku(e.target.value)} /></label>
          </div>
          <button className="link" onClick={() => file.current?.click()}><Icon name="photo" size={18} />{photo ? 'Другое фото' : 'Добавить фото'}</button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { ownPhoto(e.target.files); e.target.value = '' }} />

          <div className="story-send">
            <button className="solid" onClick={() => void send('save')}>Сохранить картинку</button>
            <button className="link" onClick={() => void send('copy')}>Скопировать</button>
            {canAirdrop() && <button className="link" onClick={() => void send('airdrop')}>AirDrop на телефон</button>}
            <p role="status">{note}</p>
          </div>
        </div>
      </div>
    </Drawer>
  )
}
