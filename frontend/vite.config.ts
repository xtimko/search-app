import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Прокси: запросы фронта на /health уходят на бэкенд (Fastify, порт 3000),
// чтобы в dev фронт и бэк были связаны без CORS.
export default defineConfig({
  plugins: [
    react(),
    // /sklad — отдельная страница (sklad.html); в проде её отдаёт бэкенд.
    {
      name: 'sklad-page',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (/^\/sklad\/?(\?|$)/.test(req.url ?? '')) req.url = '/sklad.html'
          next()
        })
      },
    },
  ],
  build: { rollupOptions: { input: ['index.html', 'sklad.html'] } },
  server: {
    proxy: {
      '/health': 'http://localhost:3000',
      '/api': 'http://localhost:3000',
      '/uploads': 'http://localhost:3000',
    },
  },
})
