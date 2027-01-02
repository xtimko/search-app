import { useRef, useState } from 'react'

// Перенос каталога с Mac на айфон одним файлом. На Mac файл собирает и
// отправляет оболочка, на телефоне его принимает phone/src/main.tsx.

type Send = { postMessage(action: 'airdrop' | 'save'): Promise<boolean> }
const w = window as unknown as { webkit?: { messageHandlers?: { phone?: Send } }; skladImport?: (file: File) => Promise<void> }

export function PhoneTransfer() {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const mac = w.webkit?.messageHandlers?.phone
  const take = w.skladImport
  if (!mac && !take) return null

  const run = async (job: () => Promise<unknown>, done: string) => {
    setBusy(true); setNote('')
    try { setNote((await job()) === false ? '' : done) } catch (e) { setNote(`Не получилось: ${(e as Error).message ?? e}.`) } finally { setBusy(false) }
  }
  return (
    <section className="transfer">
      <h3>{mac ? 'На айфон' : 'Данные с Mac'}</h3>
      <p className="meta">{mac
        ? 'Таблицы, продавцы и фото одним файлом. Телефон потом сам обновляет наличие, а новый файл нужен, когда здесь появились новые таблицы, контакты или фото.'
        : 'Свежий файл заменит таблицы, продавцов и фото в этом телефоне.'}</p>
      {mac ? (
        <div className="row">
          <button className="link" disabled={busy} onClick={() => void run(() => mac.postMessage('airdrop'), 'Выбери свой айфон в окне AirDrop.')}>{busy ? 'Собираю файл' : 'Отправить по AirDrop'}</button>
          <button className="link" disabled={busy} onClick={() => void run(() => mac.postMessage('save'), 'Файл сохранён.')}>Сохранить файл</button>
        </div>
      ) : (
        <>
          <button className="link" disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Загружаю' : 'Выбрать файл «Наличие.zip»'}</button>
          <input ref={file} type="file" accept=".zip,application/zip" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(() => take!(f), '') }} />
        </>
      )}
      <p role="status">{note}</p>
    </section>
  )
}
