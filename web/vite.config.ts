import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    proxy: {
      // В разработке /api уходит на бэкенд (по умолчанию legacy-сервер на :3100)
      '/api': {
        target: process.env.VITE_DEV_API_TARGET || 'http://localhost:3100',
        changeOrigin: true,
      },
    },
  },
})
