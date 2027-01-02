import { useEffect, useRef, useState, type ReactNode } from 'react'

export const rub = (n: number) => `${n.toLocaleString('ru-RU')} ₽`

export function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10
  const h = n % 100
  return `${n.toLocaleString('ru-RU')} ${d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many}`
}

export function ago(iso: string | null): string {
  if (!iso) return 'ещё ни разу'
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (min < 2) return 'только что'
  if (min < 60) return `${min} мин назад`
  if (min < 60 * 24) return `${Math.round(min / 60)} ч назад`
  return `${plural(Math.round(min / 1440), 'день', 'дня', 'дней')} назад`
}

const PATHS: Record<string, string> = {
  close: 'M5 5l14 14M19 5L5 19',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  grid3: 'M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z',
  grid4: [4, 9.33, 14.67, 20].flatMap((y) => [4, 9.33, 14.67, 20].map((x) => `M${x - 1} ${y - 1}h2v2h-2z`)).join(''),
  list: 'M4 6h16M4 12h16M4 18h16',
  out: 'M8 16L17 7M9 7h8v8',
  chevron: 'M6 9l6 6 6-6',
  photo: 'M3 7h4.5L9 4.5h6L16.5 7H21v12.5H3zM12 9.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z',
  story: 'M14.08 3.66A8.6 8.6 0 0 1 20.27 14.37M18.19 17.97A8.6 8.6 0 0 1 5.81 17.97M3.73 14.37A8.6 8.6 0 0 1 9.92 3.66M12 8.6v6.8M8.6 12h6.8',
  reset: 'M9 5L4 10l5 5M4 10h10.5a5 5 0 0 1 0 10H9',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
}
export function Icon({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="square" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

// Мелкие исходники не растягиваем: лучше меньше, но чётко.
export function Photo({ src, width, alt, sku, eager }: { src: string | null; width: number; alt: string; sku: string | null; eager?: boolean }) {
  if (!src) return <span className="nophoto">{sku ?? 'без фото'}</span>
  return <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" style={width < 200 ? { maxWidth: width * 1.7 } : undefined} />
}

// Меню под кнопкой: клик мимо и Esc закрывают.
export function usePopup() {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus() } }
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', esc) }
  }, [open])
  return { open, setOpen, box, button }
}

// Боковая панель: Esc и клик по фону закрывают, фокус не убегает на страницу.
export function Drawer({ label, onClose, wide, children }: { label: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    document.documentElement.style.overflow = 'hidden'
    return () => { document.documentElement.style.overflow = '' }
  }, [])
  return (
    <dialog ref={ref} className={wide ? 'drawer wide-drawer' : 'drawer'} aria-label={label} onCancel={(e) => { e.preventDefault(); onClose() }} onMouseDown={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="drawer-in">
        <button className="icon drawer-close" onClick={onClose} aria-label="Закрыть"><Icon name="close" /></button>
        {children}
      </div>
    </dialog>
  )
}
