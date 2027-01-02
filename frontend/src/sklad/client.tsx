import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Offer } from './api'
import { bestPerSize, tier, withMarkup, type Markup } from './story'
import { Icon } from './ui'

// Вид для клиента: те же модели, но с конечными ценами и без лишнего, чтобы
// делать скриншоты. Включается на время: после перезапуска снова обычный вид,
// иначе цену с наценкой легко принять за закупочную.

export interface ClientView { on: boolean; prices: boolean; sellers: boolean; sku: boolean }

export const PLAIN: ClientView = { on: false, prices: true, sellers: false, sku: true }
export const NO_MARKUP: Markup = { value: 0, unit: 'rub' }

export function savedMarkup(): Markup {
  try {
    const m = JSON.parse(localStorage.getItem('sklad_markup') ?? '')
    if (m.value >= 0 && (m.unit === 'rub' || m.unit === 'pct')) return m
  } catch { /* ещё не задавали */ }
  return NO_MARKUP
}
export function savedClient(): ClientView {
  try {
    const { prices, sellers, sku } = JSON.parse(localStorage.getItem('sklad_client') ?? '')
    return { on: false, prices: prices !== false, sellers: sellers === true, sku: sku !== false }
  } catch { return PLAIN }
}

/** Предложения глазами клиента. Без продавцов у размера остаётся одна цена; рыночная — не цена продажи, её не обещаем. */
export function clientOffers(offers: Offer[], view: ClientView, markup: Markup): Offer[] {
  return (view.sellers ? offers : bestPerSize(offers)).map(({ m, ...o }) => ({ ...o, p: m ? null : withMarkup(o.p, markup) }))
}
/** Что показать на карточке: обычная пара важнее дешёвой с дефектом. */
export const clientBest = (offers: Offer[]) => offers.reduce((a, b) => (tier(b) - tier(a) || (b.p ?? 0) - (a.p ?? 0)) < 0 ? b : a)

export function MarkupField({ markup, onChange, inputRef }: { markup: Markup; onChange: (m: Markup) => void; inputRef: RefObject<HTMLInputElement> }) {
  return (
    <fieldset className="markup">
      <legend>Наценка</legend>
      <label><span className="sr">Размер наценки</span><input ref={inputRef} inputMode="numeric" placeholder="0" value={markup.value ? markup.value.toLocaleString('ru-RU') : ''} onChange={(e) => onChange({ ...markup, value: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></label>
      {(['rub', 'pct'] as const).map((u) => <button type="button" key={u} className="toggle" aria-pressed={markup.unit === u} aria-label={u === 'rub' ? 'в рублях' : 'в процентах'} onClick={() => { if (u !== markup.unit) onChange({ value: 0, unit: u }); inputRef.current?.focus() }}>{u === 'rub' ? '₽' : '%'}</button>)}
    </fieldset>
  )
}

export function ClientMenu({ view, markup, onView, onMarkup }: { view: ClientView; markup: Markup; onView: (v: ClientView) => void; onMarkup: (m: Markup) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus() } }
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', esc) }
  }, [open])
  // Любая правка в меню сразу включает вид: иначе кажется, что она не сработала.
  const check = (key: 'prices' | 'sku' | 'sellers', label: string) => (
    <label className="check"><input type="checkbox" checked={view[key]} onChange={(e) => onView({ ...view, on: true, [key]: e.target.checked })} />{label}</label>
  )
  return (
    <div className="client" ref={box}>
      <button ref={button} className={view.on ? 'client-open on' : 'client-open'} aria-expanded={open} aria-controls="client-menu" onClick={() => setOpen(!open)}>Для клиента<Icon name="chevron" size={14} /></button>
      {open && (
        <div className="client-menu" id="client-menu" role="group" aria-label="Вид для клиента">
          <label className="check client-main"><input type="checkbox" checked={view.on} onChange={(e) => onView({ ...view, on: e.target.checked })} />Вид для клиента</label>
          <MarkupField markup={markup} inputRef={input} onChange={(m) => { onMarkup(m); if (!view.on) onView({ ...view, on: true }) }} />
          <p className={view.prices && !markup.value ? 'story-warn' : 'meta'} role="status">{!view.prices ? 'Цены скрыты.' : markup.value ? 'Добавляется ко всем ценам, итог округляется до сотен вверх.' : 'Без наценки клиент увидит закупочные цены.'}</p>
          <div className="client-show"><span className="meta">Показывать</span>{check('prices', 'Цены')}{check('sku', 'Артикулы')}{check('sellers', 'Продавцов')}</div>
        </div>
      )}
    </div>
  )
}
