import { useEffect, useState } from 'react'
import type { PhotoMatch } from './api'

export interface Shot { url: string; busy: boolean; error: string; match: PhotoMatch | null }

export function asBase64(f: File): Promise<string> {
  if (f.size > 40 * 1024 * 1024) return Promise.reject(new Error('файл больше 40 МБ'))
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(new Error('файл не читается'))
    r.readAsDataURL(f)
  })
}

// Фото можно перетащить в окно или вставить из буфера (скриншот, картинка из чата).
export function usePhotoDrop(onPhoto: ((f: File) => void) | null): boolean {
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (!onPhoto) return
    const image = (t: DataTransfer | null) => [...(t?.files ?? [])].find((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name))
    const move = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setOver(true) } }
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false) }
    const drop = (e: DragEvent) => { setOver(false); if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); const f = image(e.dataTransfer); if (f) onPhoto(f) }
    const paste = (e: ClipboardEvent) => { const f = image(e.clipboardData); if (f) { e.preventDefault(); onPhoto(f) } }
    addEventListener('dragover', move); addEventListener('dragleave', leave); addEventListener('drop', drop); addEventListener('paste', paste)
    return () => { removeEventListener('dragover', move); removeEventListener('dragleave', leave); removeEventListener('drop', drop); removeEventListener('paste', paste) }
  }, [onPhoto])
  return over
}
