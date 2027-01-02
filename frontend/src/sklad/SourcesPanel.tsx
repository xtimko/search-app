import { useCallback, useEffect, useState } from 'react'
import { addSources, loadSources, loadTabs, patchSource, removeSource, syncSource, type Source, type Tab } from './api'
import { PhoneTransfer } from './PhoneTransfer'
import { ago, Drawer, plural } from './ui'

// Таблицы продавцов: добавить ссылку, подписать, дать контакт, выбрать вкладки.
export function SourcesPanel({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [list, setList] = useState<Source[] | null>(null)
  const [links, setLinks] = useState('')
  const [adding, setAdding] = useState(false)
  const [report, setReport] = useState<{ ok: boolean; message: string }[]>([])
  const [error, setError] = useState('')

  const refresh = useCallback(() => loadSources().then(setList).catch((e) => setError(e.message)), [])
  useEffect(() => { void refresh() }, [refresh])

  const working = list?.some((s) => s.busy) ?? false
  useEffect(() => {
    if (!working) return
    const t = setInterval(() => void refresh(), 2500)
    return () => { clearInterval(t); onChanged() }
  }, [working, refresh, onChanged])

  const add = async () => {
    setAdding(true); setError(''); setReport([])
    try {
      setReport(await addSources(links)); setLinks('')
      await refresh(); onChanged()
    } catch (e) { setError((e as Error).message) } finally { setAdding(false) }
  }
  const act = async (fn: Promise<unknown>) => {
    setError('')
    try { await fn; await refresh(); onChanged() } catch (e) { setError((e as Error).message) }
  }

  return (
    <Drawer label="Таблицы продавцов" onClose={onClose}>
      <h2 className="first">Таблицы</h2>
      <form className="add" onSubmit={(e) => { e.preventDefault(); void add() }}>
        <label htmlFor="links">Ссылки на Google Таблицы</label>
        <textarea id="links" rows={3} value={links} onChange={(e) => setLinks(e.target.value)} placeholder="Можно вставить сразу несколько" disabled={adding} />
        <button className="solid" disabled={adding || !links.trim()}>{adding ? 'Загружаю, это минута-две' : 'Добавить'}</button>
      </form>
      {report.length > 0 && <ul className="report" role="status">{report.map((r, i) => <li key={i}>{r.ok ? 'Готово. ' : 'Не вышло. '}{r.message}</li>)}</ul>}
      {error && <p className="error" role="alert">{error}</p>}

      <ul className="sources">
        {list?.map((s) => <Item key={s.id} s={s} act={act} />)}
      </ul>
      <PhoneTransfer />
    </Drawer>
  )
}

function Item({ s, act }: { s: Source; act: (p: Promise<unknown>) => Promise<void> }) {
  const [tabs, setTabs] = useState<Tab[] | null>(null)
  const [tabsError, setTabsError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const save = (field: 'name' | 'contact' | 'place', value: string) => { if (value.trim() !== (s[field] ?? '')) void act(patchSource(s.id, { [field]: value.trim() })) }
  const toggleTab = (t: Tab) => {
    const next = s.tabs.some((x) => x.gid === t.gid) ? s.tabs.filter((x) => x.gid !== t.gid) : [...s.tabs, t]
    if (next.length) void act(patchSource(s.id, { tabs: next }))
  }
  return (
    <li>
      <div className="fields">
        <label><span>Продавец</span><input defaultValue={s.name} onBlur={(e) => save('name', e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
        <label><span>Куда писать</span><input defaultValue={s.contact ?? ''} placeholder="vk.com/… или @telegram" onBlur={(e) => save('contact', e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
        {s.place !== undefined && <label><span>Откуда забирать</span><input defaultValue={s.place ?? ''} placeholder="адрес" onBlur={(e) => save('place', e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>}
      </div>
      <p className="meta">{s.busy ? 'Обновляю…' : `${plural(s.items, 'позиция', 'позиции', 'позиций')}, проверено ${ago(s.checkedAt)}, ${s.changedAt ? `изменения ${ago(s.changedAt)}` : 'изменений ещё не было'}`}</p>
      {s.error && <p className="error">{s.error}</p>}
      <div className="row">
        <label className="check"><input type="checkbox" checked={s.inStock} onChange={(e) => void act(patchSource(s.id, { inStock: e.target.checked }))} />Показывать в поиске</label>
        <a className="link" href={`https://docs.google.com/spreadsheets/d/${s.sheetId}/edit#gid=${s.tabs[0]?.gid ?? 0}`} target="_blank" rel="noopener noreferrer">Открыть</a>
        <button className="link" disabled={s.busy} onClick={() => void act(syncSource(s.id))}>Обновить</button>
        <button className="link" aria-expanded={!!tabs} onClick={() => { if (tabs) return setTabs(null); setTabsError(''); loadTabs(s.id).then(setTabs, (e) => setTabsError(e.message)) }}>Вкладки</button>
        {confirm
          ? <button className="link danger" onClick={() => void act(removeSource(s.id))} onBlur={() => setConfirm(false)} autoFocus>Точно удалить?</button>
          : <button className="link" onClick={() => setConfirm(true)}>Удалить</button>}
      </div>
      {!s.inStock && <p className="meta">Только справочник: из таблицы берутся фото и названия.</p>}
      {tabsError && <p className="error">{tabsError}</p>}
      {tabs && <div className="tabs">{tabs.map((t) => <label key={t.gid} className="check"><input type="checkbox" checked={s.tabs.some((x) => x.gid === t.gid)} disabled={s.busy} onChange={() => toggleTab(t)} />{t.name.trim()}</label>)}</div>}
    </li>
  )
}
