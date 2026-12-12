/**
 * Точка входа SPA. Заменяет legacy/src/app/layout.tsx:
 * те же обёртки (Providers, Toaster), та же глобальная таблица стилей.
 * Шрифты Geist подключаются локальными файлами (@fontsource-variable/*)
 * вместо next/font/google; имена CSS-переменных сохранены (см. fonts.css).
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Шрифты Geist подключены локально (src/fonts.css), без next/font/google
import './fonts.css'
import './globals.css'
import App from './App'
import { Providers } from '@/components/providers/providers'
import { WindowTitleBar } from '@/components/finance/layout/title-bar'
import { Toaster } from '@/components/ui/toaster'
import { migrateLegacyStorageKeys } from '@/lib/finance/storage-migration'

// Перенос настроек прежнего приложения (правило 7 контракта R5-5): значения
// ключей finflow-* один раз копируются в finstat-* до отрисовки приложения
migrateLegacyStorageKeys()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers>
      {/* Своя панель заголовка окна Tauri: монтируется на всех экранах
          (заставка, вход, приложение); в браузере не рисуется (R5-3) */}
      <WindowTitleBar />
      <App />
    </Providers>
    <Toaster />
  </StrictMode>
)
