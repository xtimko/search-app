import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter-tight/wght.css'
import '../../frontend/src/sklad/sklad.css'
import { importFile, load, save } from './store'
import { sha1 } from './sha1'

// «Наличие» для айфона: та же страница и тот же движок, что на Mac, но вместо
// оболочки на Swift — браузер. Сервера нет: таблицы телефон читает у Google сам.

type Handle = (method: string, path: string, body: string) => Promise<{ status: number; body: string }>

async function start(data: string) {
  Object.assign(globalThis, {
    host: {
      light: true,
      load: () => data,
      save: (text: string) => { void save(text).catch((e) => console.error('save', e)) },
      changed: () => dispatchEvent(new Event('sklad:changed')),
      sleep: (ms: number) => new Promise((ok) => setTimeout(ok, ms)),
      sha1,
      // Закрытую таблицу Google уводит на страницу входа, и браузер отдаёт это как обрыв связи.
      http: (url: string, ms: number) => fetch(url, { signal: AbortSignal.timeout(ms), credentials: 'omit' }).then(async (r) => ({ status: r.status, url: r.url, text: await r.text() }), () => ({ status: 0, url, text: '' })),
    },
    skladImport: async (file: File) => { await importFile(file); location.reload() },
  })
  await import('../../mac/src/engine')
  const { handle, tick } = globalThis as unknown as { handle: Handle; tick: (all: boolean) => void }

  // Страница обращается к /api/sklad, как на сайте, отвечает движок.
  const net = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const api = '/api/sklad'
    if (typeof input !== 'string' || !input.startsWith(api)) return net(input, init)
    const r = await handle(init?.method ?? 'GET', input.slice(api.length), typeof init?.body === 'string' ? init.body : '')
    return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json' } })
  }

  await import('../../frontend/src/sklad/main')
  const wake = () => { if (document.visibilityState === 'visible') tick(false) }
  setTimeout(wake, 1000)
  document.addEventListener('visibilitychange', wake)
  setInterval(wake, 5 * 60_000)
}

// Иконка на экране «Домой» и вкладка Safari хранят данные раздельно, поэтому
// файл просим только там, где им будут пользоваться.
const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent)

function Welcome() {
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pick = async (f?: File) => {
    if (!f) return
    setBusy(true); setError('')
    try { await importFile(f); location.reload() } catch (e) { setError(`Не получилось: ${(e as Error).message}.`); setBusy(false) }
  }
  return (
    <div className="gate">
      <section className="empty">
        <h1>Наличие</h1>
        {iphone && !installed
          ? <p>Добавь страницу на экран «Домой». Нажми «…» или значок «Поделиться», дальше «Поделиться», «Показать больше», «Добавить на экран «Домой»». Потом открывай с иконки.</p>
          : <>
            <p>{busy ? 'Загружаю, это до минуты. Не закрывай приложение.' : 'Здесь пока пусто. Выбери файл «Наличие.zip», который передало приложение на Mac.'}</p>
            <button className="solid" disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Загружаю' : 'Выбрать файл'}</button>
            <input ref={file} type="file" accept=".zip,application/zip" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void pick(f) }} />
          </>}
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </div>
  )
}

async function boot() {
  const ready = 'serviceWorker' in navigator && navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).catch(() => null)
  void navigator.storage?.persist?.()
  const data = await load().catch(() => '')
  if (!data) return createRoot(document.getElementById('root')!).render(<Welcome />)
  // Фото отдаёт sw.js: при первом запуске ждём, пока он возьмётся за страницу.
  if (ready !== false && !navigator.serviceWorker.controller) await Promise.race([new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true })), new Promise((ok) => setTimeout(ok, 3000))])
  await start(data)
}
void boot()
