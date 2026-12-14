/**
 * Тема приложения без next-themes.
 *
 * next-themes рассчитан на SSR (Next.js): он рендерит блокирующий <script>,
 * чтобы выставить класс темы до гидрации. В SPA на Vite этот тег попадает
 * в React-дерево и даёт ошибку «Encountered a script tag while rendering
 * React component», а пользы не приносит. Здесь то же поведение — ключ
 * localStorage 'theme', значения light/dark/system, класс на <html> — но
 * без скрипта, с подпиской на системную схему и на смену ключа в других окнах.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react'

const STORAGE_KEY = 'theme'
const QUERY = '(prefers-color-scheme: dark)'

type Theme = 'light' | 'dark' | 'system'

interface ThemeContextValue {
  theme: Theme
  resolvedTheme: 'light' | 'dark'
  setTheme: (theme: Theme) => void
}

const ThemeContext = React.createContext<ThemeContextValue | undefined>(undefined)

function readStoredTheme(): Theme {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    if (value === 'light' || value === 'dark' || value === 'system') return value
  } catch {
    // localStorage недоступен (приватный режим) — работаем на значении по умолчанию
  }
  return 'system'
}

function systemTheme(): 'light' | 'dark' {
  return window.matchMedia(QUERY).matches ? 'dark' : 'light'
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readStoredTheme)
  const [system, setSystem] = useState<'light' | 'dark'>(systemTheme)

  const resolvedTheme: 'light' | 'dark' = theme === 'system' ? system : theme

  // Класс на <html> и color-scheme — как у next-themes attribute="class"
  useEffect(() => {
    const root = document.documentElement
    root.classList.remove('light', 'dark')
    root.classList.add(resolvedTheme)
    root.style.colorScheme = resolvedTheme
  }, [resolvedTheme])

  // Слежение за системной темой
  useEffect(() => {
    const media = window.matchMedia(QUERY)
    const onChange = () => setSystem(media.matches ? 'dark' : 'light')
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  // Смена ключа в другом окне приложения
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return
      const next = event.newValue
      setThemeState(next === 'light' || next === 'dark' || next === 'system' ? next : 'system')
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // запись не удалась — тема применится до перезагрузки
    }
  }, [])

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, resolvedTheme, setTheme }),
    [theme, resolvedTheme, setTheme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const context = React.useContext(ThemeContext)
  if (!context) {
    throw new Error('useTheme должен вызываться внутри Providers')
  }
  return context
}
