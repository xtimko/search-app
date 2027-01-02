# CLAUDE.md — Память проекта «СтокПоиск»

> Этот файл Claude Code читает АВТОМАТИЧЕСКИ при каждом запуске.
> Здесь — суть проекта, правила работы и КАРТА ФАЙЛОВ.
> Папка проекта одновременно является волтом Obsidian: открой её как vault.

---

## 1. Суть проекта (в одном абзаце)

**Сайт search-app.ru** (пивот с VK Mini App — см. DECISIONS 2026-07-02) — **мультикатегорийный** агрегатор стока для реселлеров (обувь/кроссовки, одежда, аксессуары — часы, сумки, головные уборы, украшения, люкс, коллекционное). Вход — только через VK ID (один аккаунт на VK-страницу; OAuth — в очереди). Две стороны: **продавцы** массово выгружают свой сток (таблицей или по одной позиции), **покупатели** быстро ищут модель+размер и связываются напрямую. **Ядро продукта — доска запросов «Ищу»** (в разработке): запрос покупателя → авто-матчинг со стоком → предложения продавцов. Монетизация (заложена, не включена): PRO-подписка продавца + промо-слоты на главной. Продавцов вручную проверяет администратор. Цель — полностью заменить чаты реселлеров.

## 2. Главные приоритеты (не нарушать)

1. **Быстрая массовая выгрузка стока** для продавцов (загрузка таблицей, автоподстановка моделей, отметка «продано» в один тап).
2. **Быстрый информативный поиск** для покупателей (запрос вида «Jordan 4 42», фильтры, карточки с ценой + продавцом + контактом).
3. **Единый справочник брендов/моделей** — чтобы поиск не разваливался из-за разнобоя в написании.

## 3. Стек

- Фронтенд: React + TypeScript + Vite, UI — собственная дизайн-система (тёмный street, `frontend/src/styles/theme.css`; VKUI удалён), vk-bridge — legacy для Mini App-контекста
- Бэкенд: Node.js + TypeScript, Fastify
- БД: PostgreSQL + Prisma (ORM)
- Импорт таблиц: SheetJS
- Хостинг (позже): фронт — Vercel, бэк+БД — Railway

## 4. КАРТА ПРОЕКТА (где что лежит — обновлять при изменениях!)

> ⚠️ Прежде чем искать по всему проекту — СНАЧАЛА смотри сюда. Это экономит токены.

| Что | Где |
|-----|-----|
| Корень монорепо: npm workspaces, скрипты dev/build/db | `package.json` |
| Пример .env для БД (Prisma) | `.env.example` |
| Прод-образ: бэкенд раздаёт API + собранный фронт | `Dockerfile` |
| Оркестрация: app + PostgreSQL | `docker-compose.yml` |
| Сниппет nginx (поддомен → контейнер :8080) | `deploy/nginx-stockpoisk.conf` |
| **Фронтенд** (Vite + React + TS) | `frontend/` |
| — точка входа React | `frontend/src/main.tsx` |
| — дизайн-система (Ice Monochrome: Unbounded+Onest (кириллица!), белый акцент, glow-поиск `.search-hero`, классы btn/chip/card/input/page-title; светлая тема `[data-theme='light']` — цвета ТОЛЬКО через переменные) | `frontend/src/styles/theme.css` |
| — тема светлая/тёмная: стор + localStorage + data-theme на html (тумблер в хедере App) | `frontend/src/theme.ts` |
| — оболочка: 2-строчный хедер (поиск в центре, категории+Бренды) + нижний таб-бар (мобайл) | `frontend/src/App.tsx` |
| — глобальный поиск хедера с живыми подсказками (`/api/suggest`) | `frontend/src/components/HeaderSearch.tsx` |
| — полоска «Сейчас ищут» под хедером (`/api/trends`) | `frontend/src/components/TrendsBar.tsx` |
| — главная: hero-поиск, промо-слот, ряды-карусели (`/api/home`), плитки брендов, тизер запросов | `frontend/src/components/HomePage.tsx` |
| — горизонтальный ряд карточек (главная, PDP: похожие/недавние) | `frontend/src/components/CardRow.tsx` |
| — карточка товара в выдаче (поиск + главная) | `frontend/src/components/ResultCard.tsx` |
| — стор избранного «Слежу» (Set id, useSyncExternalStore, оптимистичный toggle) | `frontend/src/favorites.ts` |
| — клиент избранного (`/api/favorites*`) | `frontend/src/api/favorites.ts` |
| — каталог-браузер: сайдбар/шит фильтров, чипы, пагинация «Показать ещё» | `frontend/src/components/SearchPage.tsx` |
| — панель фильтров каталога (категории, бренды-мультивыбор, размер, цена, состояние) | `frontend/src/components/CatalogFilters.tsx` |
| — страница бренда `/brand/:id`: шапка + каталог бренда | `frontend/src/components/BrandPage.tsx` |
| — страница продавца: разделы Сток / Добавить / Импорт, вид таблица/карточки | `frontend/src/components/SellerPage.tsx` |
| — компактная таблица стока (инлайн: цена, размеры, продано) | `frontend/src/components/StockTable.tsx` |
| — `/profile` (сделки, «Слежу», рейтинг) и `/settings` (данные продавца, входы, выход) — один компонент, проп `section`; вход через меню аватара в `App.tsx` | `frontend/src/components/ProfilePage.tsx` |
| — форма профиля продавца (карточка ↔ форма) | `frontend/src/components/ProfileForm.tsx` |
| — админ-страница: модерация продавцов + справочник + раздел «Карточки моделей» | `frontend/src/components/AdminPage.tsx` |
| — админ: карточки моделей (очередь модерации, правка имя/артикул/категория/алиасы/фото/паспорт) | `frontend/src/components/AdminModelCards.tsx` |
| — клиент профиля (`/api/seller/me`) | `frontend/src/api/seller.ts` |
| — клиент админки (`/api/admin/*`) | `frontend/src/api/admin.ts` |
| — клиент авторизации VK ID (`/api/auth/*`) | `frontend/src/api/auth.ts` |
| — клиент чатов и сделок (`/api/chats*`, `/api/deals*`) | `frontend/src/api/chats.ts` |
| — клиент публичного профиля продавца | `frontend/src/api/sellers.ts` |
| — мини-профиль продавца (модал: галочка «Проверенный», неподделываемая VK-ссылка, метрики, отзывы, товары) | `frontend/src/components/SellerModal.tsx` |
| — знак «официальный/подтверждённый» + `vkProfileUrl(vkId)` (защита от клонов) | `frontend/src/components/VerifiedBadge.tsx` |
| — юр-страницы `/privacy` и `/terms` (152-ФЗ; реквизиты оператора — плейсхолдеры) | `frontend/src/components/LegalPage.tsx` |
| — доска запросов: форма + лента + отклик (`RequestsPage`) | `frontend/src/components/RequestsPage.tsx` |
| — клиент доски запросов | `frontend/src/api/requests.ts` |
| — раздел «Аналитика спроса» (PRO): дефицит, что ищут, продажи, unmet | `frontend/src/components/AnalyticsPage.tsx` |
| — клиент аналитики (`/api/analytics/*`) | `frontend/src/api/analytics.ts` |
| — раздел «Чаты»: диалоги + окно (офферы, плашка сделки) + под-вкладка «Сделки» | `frontend/src/components/ChatsPage.tsx` |
| — гейт «Войти через VK» для приватных разделов | `frontend/src/components/LoginGate.tsx` |
| — vk-bridge: init + мягкая авторизация (личность по vk_id, Mini App-контекст) | `frontend/src/vk.ts` |
| — заголовки авторизации к API (`x-vk-user-id`) | `frontend/src/api/client.ts` |
| — массовая загрузка (xlsx-шаблон, парсинг, preview/commit) | `frontend/src/components/ImportPanel.tsx` |
| — клиент поиска (`/api/search`) | `frontend/src/api/search.ts` |
| — каталог: `GET /api/catalog` (агрегаты; фильтры brands/size/price/condition; `?ids=` батч; offset+total), `GET /api/catalog/:id` (товар+офферы+sales+related), `GET /api/home` (ряды главной), suggest/trends, `/api/brands/top`+`/api/brands/:id` | `backend/src/routes/catalog.ts` |
| — клиент каталога | `frontend/src/api/catalog.ts` |
| — карточка модели в каталоге + сердечко HeartButton | `frontend/src/components/ProductCard.tsx` |
| — страница товара: крошки, офферы по размерам, график цен (SVG), «Детали товара» (паспорт), бейдж «−N% от ритейла», похожие, недавно смотрели | `frontend/src/components/ProductPage.tsx` |
| — недавно просмотренные модели (localStorage, для PDP и главной) | `frontend/src/recent.ts` |
| — клиент импорта (SheetJS) | `frontend/src/api/import.ts` |
| — загрузка фото: multipart → sharp → WebP → `/uploads` (volume) | `backend/src/routes/upload.ts` |
| — клиент загрузки фото | `frontend/src/api/upload.ts` |
| — выбор фото: файл или ссылка + превью (админка, формы) | `frontend/src/components/PhotoPicker.tsx` |
| — клиент справочника (fetch `/api/brands`, `/api/models`) | `frontend/src/api/directory.ts` |
| — клиент стока (`createListing`, `fetchMyListings`) | `frontend/src/api/listings.ts` |
| — компонент автоподстановки (debounce, навигация клавишами) | `frontend/src/components/Autocomplete.tsx` |
| — форма добавления позиции (размеры зависят от категории) | `frontend/src/components/ListingForm.tsx` |
| — карточка группы стока: размеры-чипы (продано в тап), правка цены/размеров, удаление | `frontend/src/components/StockGroupCard.tsx` |
| — конфиг Vite (dev-прокси `/health` и `/api` → бэкенд) | `frontend/vite.config.ts` |
| Конфиг превью-сервера (для dev-просмотра) | `.claude/launch.json` |
| **Бэкенд** (Fastify + TS) | `backend/` |
| — сервер: `/health`, регистрация роутов, раздача SPA (прод), закрытие БД | `backend/src/index.ts` |
| — VK ID OAuth: login/callback/me/logout + `GET /api/auth/security` (мои входы) | `backend/src/routes/auth.ts` |
| — аудит-журнал безопасности: `logAudit(req,…)` (входы/выходы, действия модерации) | `backend/src/audit.ts` |
| — чаты: диалоги по товару, сообщения, unread (`/api/chats*`) | `backend/src/routes/chats.ts` |
| — сделки: офферы в чате, accept/confirm/cancel, резерв, отзыв, гарант (проверенный/свой/убрать), `GET /api/guarantors` (`/api/deals*`) | `backend/src/routes/deals.ts` |
| — публичный профиль продавца: метрики/отзывы/товары (`/api/sellers/:id/profile`) | `backend/src/routes/sellers.ts` |
| — доска запросов «Ищу»: матчинг, отклик=чат+оффер (`/api/requests*`) | `backend/src/routes/requests.ts` |
| — аналитика спроса (PRO): `/api/analytics/demand` (спрос/дефицит/продажи/unmet) | `backend/src/routes/analytics.ts` |
| — подписанные сессии (httpOnly-cookie, HMAC) | `backend/src/session.ts` |
| — ретро-атрибуция спроса: новые модели подхватывают старые «не нашли»-поиски | `backend/src/demand.ts` |
| — «Слежу»: `GET/POST/DELETE /api/favorites*` (избранные модели, фундамент уведомлений) | `backend/src/routes/favorites.ts` |
| — экземпляр Prisma Client | `backend/src/db.ts` |
| — справочник: `GET /api/categories`/`brands`/`models` (поиск) + `POST /api/models` (своя модель) | `backend/src/routes/directory.ts` |
| — эндпоинты стока: `POST`/`GET`/`PATCH`/`DELETE /api/listings` (пока от dev-продавца) | `backend/src/routes/listings.ts` |
| — поиск покупателя: `GET /api/search` (парсер строки + нечёткий поиск pg_trgm + ранжирование + фильтры; документ модели включает расцветки живых офферов — коллабы ищутся с обеих сторон) | `backend/src/routes/search.ts` |
| — массовый импорт: `POST /api/import/preview`/`commit` | `backend/src/routes/import.ts` |
| — профиль продавца: `GET`/`PATCH /api/seller/me` | `backend/src/routes/seller.ts` |
| — админка (доступ по роли: сессия VK ID + `ADMIN_VK_IDS`): модерация (продавцы+verified+детектор клонов) + гаранты + журнал (`GET /api/admin/audit`) + справочник + карточки моделей | `backend/src/routes/admin.ts` |
| **Раздел «Наличие» (`/sklad`)** — закрытый (только `ADMIN_VK_IDS`) поиск по Google-таблицам поставщиков, отдельный дизайн и сборка | `frontend/sklad.html`, `frontend/src/sklad/`, `backend/src/sheets/` |
| — роуты `/api/sklad*`: каталог одним JSON (gzip+ETag), таблицы (CRUD, вкладки, обновить), ритейл | `backend/src/routes/sklad.ts` |
| — разбор .xlsx (`xlsx.ts`) и чтение zip с диска на сервере (`zip.ts`, yauzl) | `backend/src/sheets/{xlsx,zip}.ts` |
| — разбор вкладки: колонки по заголовкам, артикул/размер/цена, привязка фото | `backend/src/sheets/parse.ts` |
| — размеры: US→EU по брендам, трети adidas, размеры внутри названия | `backend/src/sheets/sizes.ts` |
| — бренд, пол, чистка названий, линейки моделей | `backend/src/sheets/names.ts` |
| — синхронизация: отпечаток по CSV → .xlsx только при изменениях, очередь, расписание 3 ч | `backend/src/sheets/sync.ts` |
| — недостающие фото с wayoff.ru (sitemap, сверка артикула, 1 запрос/с) | `backend/src/sheets/photos.ts` |
| — сборка каталога: склейка по артикулу + расчёт «Выгодных» (`assemble.ts`, чистая логика), запрос к БД и кэш (`catalog.ts`) | `backend/src/sheets/{assemble,catalog}.ts` |
| — правила без БД и сети, общие с приложением для Mac (ссылки, вкладки, контакты, поиск фото) | `backend/src/sheets/shared.ts` |
| — поиск в браузере: сленг, опечатки, размеры в строке | `frontend/src/sklad/search.ts` |
| — поиск по фото: выбор, перетаскивание, ⌘V (кнопка видна, если каталог отдал `photo: true` — пока только приложение) | `frontend/src/sklad/photo.ts` |
| — карточка для истории 1080×1920: рисование и вывод файла (`story.ts`), окно с наценкой и выбором размеров (`StoryPanel.tsx`), знак Concierge (`logo.svg`) | `frontend/src/sklad/{story.ts,StoryPanel.tsx,logo.svg}` |
| — вид для клиента (скриншоты): меню, наценка на все цены, что скрыть | `frontend/src/sklad/client.tsx` |
| — экран / карточка модели / панель таблиц / стили | `frontend/src/sklad/{App,ProductPanel,SourcesPanel,ui}.tsx`, `sklad.css` |
| Стиль Concierge: принципы, цвета, шрифты, референсы, проверка (**читать перед дизайном карточек и `/sklad`**) | `docs/brand/STYLE.md` |
| Логотип Concierge (сервис владельца): SVG + PNG чёрный и белый | `docs/brand/` |
| **Приложение «Наличие» для Mac** — тот же экран `/sklad` без сервера и входа; сборка `mac/build.sh` → `mac/dist/Наличие.app` | `mac/` |
| — движок: отвечает на `/api/sklad*`, данные в одном файле (общая логика из `backend/src/sheets/`) | `mac/src/engine.ts` |
| — окно, меню, схема `app://` / сеть, файлы, JavaScriptCore / чтение zip | `mac/Sources/{main,Engine,Zip}.swift` |
| — фото: подготовка, вырезание из фона, отпечатки, чтение артикула (Apple Vision) / сравнение | `mac/Sources/{Images,Similar}.swift` |
| — вкладываемый каталог (данные поставщиков, НЕ в гите) | `mac/seed/` |
| **«Наличие» для айфона** — та же страница и движок как веб-приложение с иконкой; публикация `phone/deploy.sh` → GitHub Pages (ветка `gh-pages`, **только пустая страница, без данных**) | `phone/` |
| — запуск, экран «выбери файл», замена оболочки браузером / хранение и приём файла с Mac / работа без интернета | `phone/src/{main.tsx,store.ts,sw.js}` |
| — таблицы в CSV вместо .xlsx (280 КБ вместо 95 МБ) | `backend/src/sheets/csv.ts` |
| — передача каталога с Mac: кнопка / сборка файла | `frontend/src/sklad/PhoneTransfer.tsx`, `pack()` в `mac/Sources/Engine.swift` |
| **Схема БД** (PostgreSQL): Category(дерево), Brand, Model(+sku/status/imageUrl+паспорт: colorway/retailPrice/releaseYear/description), Listing, Seller(+verified — «официальный», защита от клонов), Favorite(«Слежу»), Conversation, Message, Deal(+guarantorId), Guarantor(проверенные гаранты), Review, Request(+Response), SearchLog, AuditLog(журнал безопасности); для `/sklad`: SheetSource, SheetItem, SheetProduct | `prisma/schema.prisma` |
| История миграций (init + catalog_revision) | `prisma/migrations/` |
| Seed справочника (категории + бренды + модели, с алиасами) | `prisma/seed.ts` |
| Анализ реального чата запросов (спрос, форматы) | `docs/research/vk_chat_analysis.md` |

## 5. Правила работы Claude (ВАЖНО)

- **Перед правкой** — свериться с этой картой и с `docs/STATUS.md`. Не читать весь проект без необходимости.
- **После выполнения задачи** — ОБНОВИТЬ: карту файлов выше (если появились новые файлы), `docs/STATUS.md` (что сделано/в работе), при важном выборе — `docs/DECISIONS.md`.
- **Не переобсуждать** уже принятые решения — они в `docs/DECISIONS.md`.
- Менять минимально необходимое. Не рефакторить без запроса.
- Один язык на весь проект — TypeScript.
- Спрашивать, если задача неоднозначна, а не угадывать.

## 6. Связанные документы

- `docs/STATUS.md` — текущий статус, задачи, прогресс
- `docs/ROADMAP.md` — план «до уровня StockX» (7 фаз, выполняем по одной)
- `docs/DECISIONS.md` — журнал принятых решений
- `docs/ARCHITECTURE.md` — структура данных и устройство модулей
- `docs/DEPLOY.md` — инструкция деплоя (Vercel + Railway) + регистрация Mini App
- `docs/TZ.md` — полное техническое задание (бизнес-требования)
