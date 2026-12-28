import Fastify from 'fastify'
import path from 'node:path'
import { existsSync } from 'node:fs'
import fastifyStatic from '@fastify/static'
import fastifyCookie from '@fastify/cookie'
import { prisma } from './db'
import { authRoutes } from './routes/auth'
import { chatRoutes } from './routes/chats'
import { dealRoutes } from './routes/deals'
import { sellerRoutesPublic } from './routes/sellers'
import { requestRoutes } from './routes/requests'
import { analyticsRoutes } from './routes/analytics'
import { catalogRoutes } from './routes/catalog'
import { favoriteRoutes } from './routes/favorites'
import { uploadRoutes, UPLOAD_DIR } from './routes/upload'
import { directoryRoutes } from './routes/directory'
import { listingRoutes } from './routes/listings'
import { searchRoutes } from './routes/search'
import { importRoutes } from './routes/import'
import { sellerRoutes } from './routes/seller'
import { adminRoutes } from './routes/admin'
import { skladRoutes } from './routes/sklad'

// trustProxy: за nginx читаем X-Forwarded-Proto/Host — иначе req.protocol='http'
// и redirect_uri уйдёт в VK ID как http://… (не совпадёт с зарегистрированным https).
const app = Fastify({ logger: true, trustProxy: true })

// Тестовый эндпоинт — проверка, что бэкенд жив и связан с фронтом.
app.get('/health', async () => {
  return {
    status: 'ok',
    service: 'stockpoisk-backend',
    time: new Date().toISOString(),
  }
})

// Cookie (сессии VK ID).
app.register(fastifyCookie)
// Авторизация через VK ID.
app.register(authRoutes)
// Встроенные чаты.
app.register(chatRoutes)
// Сделки (офферы в чате, подтверждение, резерв).
app.register(dealRoutes)
// Публичные профили продавцов (рейтинг, отзывы).
app.register(sellerRoutesPublic)
// Доска запросов «Ищу».
app.register(requestRoutes)
// Аналитика спроса (PRO).
app.register(analyticsRoutes)
// Каталог (карточки моделей + офферы, как StockX).
app.register(catalogRoutes)
// «Слежу» — избранные модели.
app.register(favoriteRoutes)
// Загрузка фото (multipart → WebP) + раздача /uploads.
app.register(uploadRoutes)
app.register(fastifyStatic, { root: UPLOAD_DIR, prefix: '/uploads/', decorateReply: false })
// Эндпоинты единого справочника брендов/моделей.
app.register(directoryRoutes)
// Эндпоинты стока (листинги продавца).
app.register(listingRoutes)
// Эндпоинт поиска покупателя.
app.register(searchRoutes)
// Эндпоинты массового импорта стока.
app.register(importRoutes)
// Профиль продавца.
app.register(sellerRoutes)
// Админ-панель (модерация + справочник).
app.register(adminRoutes)
// «Наличие»: закрытый поиск по таблицам поставщиков.
app.register(skladRoutes)

// Прод: бэкенд раздаёт собранный фронт (SPA) с того же origin.
// В dev фронт обслуживает Vite, dist может отсутствовать — тогда пропускаем.
const frontendDist = path.join(__dirname, '../../frontend/dist')
if (existsSync(frontendDist)) {
  app.register(fastifyStatic, { root: frontendDist })
  // Отдельная лёгкая страница со своей сборкой (frontend/sklad.html).
  app.get('/sklad', (_req, reply) => reply.sendFile('sklad.html'))
  app.setNotFoundHandler((req, reply) => {
    const url = req.raw.url || ''
    if (req.method === 'GET' && !url.startsWith('/api') && url !== '/health') {
      return reply.sendFile('index.html')
    }
    return reply.code(404).send({ error: 'not found' })
  })
}

// Корректно закрываем соединение с БД при остановке сервера.
app.addHook('onClose', async () => {
  await prisma.$disconnect()
})

const port = Number(process.env.PORT) || 3000

app
  .listen({ port, host: '0.0.0.0' })
  .then((address) => app.log.info(`backend готов: ${address}`))
  .catch((err) => {
    app.log.error(err)
    process.exit(1)
  })
