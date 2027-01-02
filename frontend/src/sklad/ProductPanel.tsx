import { useRef, useState } from 'react'
import { setRetail, type Offer, type Product, type Supplier } from './api'
import { sizeKey } from './search'
import { ago, Drawer, Icon, Photo, rub } from './ui'
import { dealText } from './App'
import { StoryPanel } from './StoryPanel'

export function ProductPanel({ p, suppliers, sizes, onClose, onSaved }: { p: Product; suppliers: Map<number, Supplier>; sizes: string[]; onClose: () => void; onSaved: () => void }) {
  const [toast, setToast] = useState('')
  const [story, setStory] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const say = (t: string) => { setToast(t); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(''), 2600) }
  const copy = (text: string, done: string) => navigator.clipboard.writeText(text).then(() => say(done), () => say('Браузер не дал скопировать'))

  // Группы по размеру, внутри — от дешёвого к дорогому. Выбранные размеры первыми.
  const groups = new Map<string, Offer[]>()
  for (const o of p.o) groups.set(o.z, [...(groups.get(o.z) ?? []), o])
  const picked = (list: Offer[]) => sizes.includes(sizeKey(list[0]))
  const rows = [...groups].sort((a, b) => Number(picked(b[1])) - Number(picked(a[1])))
  const min = Math.min(...p.o.map((o) => o.p ?? Infinity))
  const involved = [...new Set(p.o.map((o) => o.s))].map((id) => suppliers.get(id)!).filter(Boolean)

  const ask = (o: Offer) => {
    const s = suppliers.get(o.s)
    if (!s?.contact) return
    const size = o.z === '—' || o.z === 'OS' ? '' : `, размер ${o.z}`
    void copy(`Привет! ${p.n}${p.sku ? ` (${p.sku})` : ''}${size}${o.p && !o.m ? ` за ${rub(o.p)}` : ''} ещё в наличии?`, 'Сообщение скопировано, вставь его в чат')
    window.open(s.contact, '_blank', 'noopener')
  }

  if (story) return <StoryPanel p={p} suppliers={suppliers} sizes={sizes} onBack={() => setStory(false)} />

  return (
    <Drawer label={p.n} onClose={onClose}>
      <div className="tile big"><Photo src={p.p} width={p.ps} alt={p.n} sku={null} eager />{!p.p && <span className="nophoto">фото нет</span>}<button className="icon make-story" onClick={() => setStory(true)} aria-label="Карточка для истории" title="Карточка для истории"><Icon name="story" size={20} /></button></div>
      <h2>{p.n}</h2>
      <p className="facts">
        {p.sku && <button className="link" onClick={() => copy(p.sku!, 'Артикул скопирован')} title="Скопировать артикул">{p.sku} <Icon name="copy" size={13} /></button>}
        {p.g && <span>{p.g === 'W' ? 'женские' : 'детские / GS'}</span>}
        <Retail p={p} onSaved={onSaved} />
      </p>
      {p.d && <p className="verdict"><b>−{p.d.pct}%</b> за {p.o[p.d.o].z}: {rub(p.o[p.d.o].p!)}, {dealText(p.d)}</p>}

      <table className="offers">
        <thead className="sr"><tr><th>Размер</th><th>Цена</th><th>Продавец</th><th>Связь</th></tr></thead>
        {rows.map(([z, list]) => (
          <tbody key={z} className={picked(list) ? 'picked' : undefined}>
            {[...list].sort((a, b) => (a.p ?? 1e9) - (b.p ?? 1e9)).map((o, i) => {
              const s = suppliers.get(o.s)
              return (
                <tr key={i}>
                  <th scope="row">{i === 0 && <span className="z">{z}</span>}{i === 0 && o.a && <i title="В таблице указан только US, перевёл в EU по размерной сетке">≈</i>}</th>
                  <td className={o.p === min ? 'price best' : 'price'}>{o.p ? rub(o.p) : <span className="ask">по запросу</span>}</td>
                  <td>{s?.name}<span className="meta">{[o.m && 'рыночная цена', o.n, o.q > 1 && `${o.q} шт.`, o.l].filter(Boolean).join(', ')}</span></td>
                  <td>{s?.contact
                    ? <button className="link" onClick={() => ask(o)}>Написать</button>
                    : <a className="icon" href={s?.url} target="_blank" rel="noopener noreferrer" aria-label={`Открыть таблицу «${s?.name}»`} title="Открыть таблицу"><Icon name="out" /></a>}</td>
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>

      <ul className="fresh">
        {involved.map((s) => <li key={s.id}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a><span>проверено {ago(s.checkedAt)}, {s.changedAt ? `изменения ${ago(s.changedAt)}` : 'изменений ещё не было'}</span></li>)}
      </ul>
      <p className={toast ? 'toast on' : 'toast'} role="status">{toast}</p>
    </Drawer>
  )
}

function Retail({ p, onSaved }: { p: Product; onSaved: () => void }) {
  const [edit, setEdit] = useState(false)
  const [value, setValue] = useState(p.r ? String(p.r) : '')
  const [error, setError] = useState('')
  if (!edit) return <button className="link" onClick={() => setEdit(true)}>{p.r ? `ритейл ${rub(p.r)}` : 'указать ритейл'}</button>
  const save = async () => {
    const n = Number(value.replace(/\D/g, '')) || null
    try { await setRetail(p.k, n); setEdit(false); onSaved() } catch (e) { setError((e as Error).message) }
  }
  return (
    <form className="retail" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <label><span className="sr">Ритейл в рублях</span><input autoFocus inputMode="numeric" placeholder="ритейл, ₽" value={value} onChange={(e) => setValue(e.target.value)} /></label>
      <button className="link">Сохранить</button>
      {error && <span role="alert">{error}</span>}
    </form>
  )
}
