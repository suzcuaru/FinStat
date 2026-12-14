import React, { useEffect, useState, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Wallet, Database, RefreshCw } from 'lucide-react'
import { useFinanceStore } from '@/lib/finance/store'
import { useAuthStore } from '@/lib/finance/auth-store'
import { useHydrated } from '@/hooks/use-hydrated'
import { useTheme } from '@/components/providers/providers'
import { exportToJSON, exportToCSV, downloadFile } from '@/lib/finance/utils'
import { AppLayout, type TabId } from '@/components/finance/layout/app-layout'
import { DashboardTab } from '@/components/finance/dashboard/dashboard-tab'
import { TransactionsTab } from '@/components/finance/transactions/transactions-tab'
import { TransactionFormDialog } from '@/components/finance/transactions/transaction-form-dialog'
import { AccountsTab } from '@/components/finance/accounts/accounts-tab'
import { AnalyticsTab } from '@/components/finance/analytics/analytics-tab'
import { BudgetsTab } from '@/components/finance/budgets/budgets-tab'
import { SettingsTab } from '@/components/finance/settings/settings-tab'
import { PortfolioTab } from '@/components/finance/portfolio/portfolio-tab'
import { RestoreBackupDialog } from '@/components/finance/settings/restore-backup-dialog'
import { CurrencyRatesTab } from '@/components/finance/currency/currency-rates-tab'
import { useToast } from '@/hooks/use-toast'
import { LoginScreen } from '@/components/finance/auth/login-screen'
import { OnboardingModal } from '@/components/finance/auth/onboarding-modal'
import { migrateLocalStorageToDB } from '@/lib/finance/settings-utils'
import { apiPost, FINSTAT_MAINTENANCE_EVENT } from '@/lib/finance/api'

// ─── Splash screen constants ──────────────────────────────────────
type SplashState = 'LOADING' | 'CHECKS_COMPLETE' | 'MIN_TIME_ELAPSED' | 'READY_TO_DISMISS'

type CheckItemStatus = 'pending' | 'checking' | 'ok' | 'error'

interface CheckItem {
  label: string
  status: CheckItemStatus
  error?: string
}

const MIN_SPLASH_DURATION_MS = 4000

const SYSTEM_CHECKS: Array<{ label: string; delay: number }> = [
  { label: 'Интерфейс', delay: 400 },
  { label: 'База данных', delay: 1000 },
  { label: 'Настройки', delay: 1600 },
  { label: 'Курсы валют', delay: 2200 },
]

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard')
  // Переход из «Портфеля» сразу на подвкладку «Плагины» в Настройках
  const [settingsTarget, setSettingsTarget] = useState<'plugins' | undefined>(undefined)
  const { accounts, transactions, categories, initializeDemoData, initializeFromDB, generateRecurringTransactions, isLoading } =
    useFinanceStore()
  const { isAuthenticated, onboardingCompleted, completeOnboarding, loadAuth, skipDemoData } = useAuthStore()
  const hydrated = useHydrated()
  const { toast } = useToast()
  const { resolvedTheme } = useTheme()

  // ─── Splash screen state ────────────────────────────────────────
  const [splashState, setSplashState] = useState<SplashState>('LOADING')
  const [checkItems, setCheckItems] = useState<CheckItem[]>(
    SYSTEM_CHECKS.map((c) => ({ label: c.label, status: 'pending' as CheckItemStatus }))
  )
  const [progress, setProgress] = useState(0)
  const [splashVisible, setSplashVisible] = useState(true)
  const [splashFading, setSplashFading] = useState(false)
  const [loadingDots, setLoadingDots] = useState(0)
  const splashStartRef = useRef(Date.now())
  const minTimeElapsedRef = useRef(false)
  const checksCompleteRef = useRef(false)
  const hasErrorRef = useRef(false)

  // Re-apply accent color when theme changes (so inline CSS variables use correct lightness)
  useEffect(() => {
    try {
      const saved = localStorage.getItem('finstat-accent-color')
      if (saved) {
        const parsed = JSON.parse(saved) as { hue: number; chroma: number }
        const root = document.documentElement
        const isDark = root.classList.contains('dark')
        const primaryLightness = isDark ? 0.696 : 0.527
        const primaryFg = isDark ? 'oklch(0.13 0.003 250)' : 'oklch(0.985 0 0)'
        const chart1Lightness = isDark ? 0.769 : 0.696
        const { hue, chroma } = parsed

        root.style.setProperty('--primary', `oklch(${primaryLightness} ${chroma} ${hue})`)
        root.style.setProperty('--primary-foreground', primaryFg)
        root.style.setProperty('--ring', `oklch(${primaryLightness} ${chroma} ${hue})`)
        root.style.setProperty('--chart-1', `oklch(${chart1Lightness} ${Math.min(chroma + 0.02, 0.17)} ${hue})`)
        root.style.setProperty('--chart-2', `oklch(${primaryLightness} ${chroma} ${hue})`)
        root.style.setProperty('--chart-3', `oklch(0.398 0.07 ${hue})`)
        root.style.setProperty('--sidebar-primary', `oklch(${primaryLightness} ${chroma} ${hue})`)
        root.style.setProperty('--sidebar-primary-foreground', primaryFg)
        root.style.setProperty('--sidebar-ring', `oklch(${primaryLightness} ${chroma} ${hue})`)
      }
    } catch {
      // ignore
    }
  }, [resolvedTheme])

  // Add transaction dialog state
  const [addDialogOpen, setAddDialogOpen] = useState(false)

  // Load auth state from database on mount
  useEffect(() => {
    loadAuth()
  }, [loadAuth])

  // On logout or session expiry: forget the previous user's data and start from the dashboard
  useEffect(() => {
    const reset = () => {
      setActiveTab('dashboard')
      useFinanceStore.setState({
        accounts: [],
        transactions: [],
        categories: [],
        budgets: [],
        goals: [],
        recurringTransactions: [],
      })
    }
    window.addEventListener('finstat-session-expired', reset)
    return () => window.removeEventListener('finstat-session-expired', reset)
  }, [])

  // ─── Maintenance mode (server is restoring from a backup) ────────
  // Ответ 503 — это не истечение сессии: вход сохраняется, показываем заглушку
  const [maintenanceMessage, setMaintenanceMessage] = useState<string | null>(null)
  useEffect(() => {
    const handler = (e: Event) => {
      const { message } = (e as CustomEvent).detail as { message?: string }
      setMaintenanceMessage(message || 'Идёт восстановление из резервной копии')
    }
    window.addEventListener(FINSTAT_MAINTENANCE_EVENT, handler)
    return () => window.removeEventListener(FINSTAT_MAINTENANCE_EVENT, handler)
  }, [])

  // Пока сервер в режиме обслуживания — опрашиваем healthCheck;
  // как только сервер снова отвечает, возвращаемся и перечитываем данные
  useEffect(() => {
    if (!maintenanceMessage) return
    const timer = setInterval(async () => {
      try {
        await apiPost('healthCheck')
        setMaintenanceMessage(null)
        if (useAuthStore.getState().isAuthenticated) {
          void useFinanceStore.getState().initializeFromDB()
        }
      } catch {
        // Всё ещё идёт восстановление — ждём дальше
      }
    }, 3000)
    return () => clearInterval(timer)
  }, [maintenanceMessage])

  // ─── Restore dialog on the startup lock screen ───────────────────
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false)
  const handleRestoredOnStartup = useCallback(() => {
    // Восстановление прошло успешно — перезапускаем проверки запуска
    setCheckItems(SYSTEM_CHECKS.map((c) => ({ label: c.label, status: 'pending' as CheckItemStatus })))
    setProgress(0)
    checksCompleteRef.current = false
    minTimeElapsedRef.current = false
    hasErrorRef.current = false
    splashStartRef.current = Date.now()
    setSplashState('LOADING')
  }, [])

  // Initialize data from database on first authenticated load.
  // Demo data is never seeded silently: it is created only on request from Settings.
  useEffect(() => {
    if (hydrated && isAuthenticated) {
      initializeFromDB()
    }
  }, [hydrated, isAuthenticated, initializeFromDB])

  // ─── Settings migration on first load ──────────────────────────────
  useEffect(() => {
    if (hydrated && isAuthenticated) {
      migrateLocalStorageToDB()
    }
  }, [hydrated, isAuthenticated])

  // Generate recurring transactions on load
  useEffect(() => {
    if (isAuthenticated && !isLoading && transactions.length > 0) {
      generateRecurringTransactions().then((count) => {
        if (count > 0) {
          toast({
            title: 'Повторяющиеся транзакции',
            description: `Создано ${count} повторяющ${count === 1 ? 'ейся' : count >= 2 && count <= 4 ? 'ихся' : 'ихся'} транзакци${count === 1 ? 'я' : count >= 2 && count <= 4 ? 'и' : 'й'}`,
          })
        }
      })
    }
  }, [isAuthenticated, isLoading, generateRecurringTransactions, toast])

  // Listen for navigation events from child components
  useEffect(() => {
    const handler = (e: Event) => {
      const tab = (e as CustomEvent).detail as TabId
      if (tab) setActiveTab(tab)
    }
    window.addEventListener('finstat-navigate', handler)
    return () => window.removeEventListener('finstat-navigate', handler)
  }, [])

  // Listen for status content events from tab components
  const [statusContent, setStatusContent] = useState<React.ReactNode>(null)
  useEffect(() => {
    const handler = (e: Event) => {
      const { content } = (e as CustomEvent).detail as { content: React.ReactNode | null }
      setStatusContent(content)
    }
    window.addEventListener('finstat-status-content', handler)
    return () => window.removeEventListener('finstat-status-content', handler)
  }, [])

  // Tab change handler that also clears status content
  const handleTabChange = useCallback((tab: TabId) => {
    if (tab === 'settings') setSettingsTarget(undefined)
    setActiveTab(tab)
    setStatusContent(null)
  }, [])

  const openPlugins = useCallback(() => {
    setSettingsTarget('plugins')
    setActiveTab('settings')
    setStatusContent(null)
  }, [])

  const handleAddTransaction = useCallback(() => {
    setAddDialogOpen(true)
  }, [])

  const handleExportJSON = useCallback(() => {
    const json = exportToJSON(accounts, transactions, categories)
    downloadFile(json, `finstat-export-${new Date().toISOString().slice(0, 10)}.json`, 'application/json')
  }, [accounts, transactions, categories])

  const handleExportCSV = useCallback(() => {
    const csv = exportToCSV(transactions, categories, accounts)
    downloadFile(csv, `finstat-export-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8')
  }, [accounts, transactions, categories])

  // ─── Health check API call ───────────────────────────────────────
  const handleHealthCheck = useCallback(async () => {
    try {
      const data = await apiPost<{ ok?: boolean }>('healthCheck')
      return data.ok === true
    } catch {
      return false
    }
  }, [])

  // ─── Run system checks sequentially after hydration ──────────────
  useEffect(() => {
    if (!hydrated) return

    const runChecks = async () => {
      for (let i = 0; i < SYSTEM_CHECKS.length; i++) {
        const check = SYSTEM_CHECKS[i]

        // Wait for the stagger delay
        await new Promise((r) => setTimeout(r, check.delay - (i > 0 ? SYSTEM_CHECKS[i - 1].delay : 0)))

        // Set to "checking"
        setCheckItems((prev) =>
          prev.map((item, idx) => (idx === i ? { ...item, status: 'checking' as CheckItemStatus } : item))
        )

        // If this is "База данных", do the real health check
        if (check.label === 'База данных') {
          const ok = await handleHealthCheck()
          if (!ok) {
            hasErrorRef.current = true
          }
          setCheckItems((prev) =>
            prev.map((item, idx) =>
              idx === i
                ? ok
                  ? { ...item, status: 'ok' as CheckItemStatus }
                  : { ...item, status: 'error' as CheckItemStatus, error: 'Нет подключения' }
                : item
            )
          )
        } else {
          // Simulate a brief check
          await new Promise((r) => setTimeout(r, 300))
          setCheckItems((prev) =>
            prev.map((item, idx) => (idx === i ? { ...item, status: 'ok' as CheckItemStatus } : item))
          )
        }
      }

      // Only mark checks as complete if there are NO errors
      if (!hasErrorRef.current) {
        checksCompleteRef.current = true
        if (minTimeElapsedRef.current) {
          setSplashState('READY_TO_DISMISS')
        } else {
          setSplashState('CHECKS_COMPLETE')
        }
      } else {
        // There are errors — stay on splash, show recovery dialog
        // Don't set checksCompleteRef so the splash won't auto-dismiss
        setSplashState('LOADING')
      }
    }

    runChecks()
  }, [hydrated, handleHealthCheck])

  // ─── 15-second minimum timer ────────────────────────────────────
  useEffect(() => {
    const elapsed = Date.now() - splashStartRef.current
    const remaining = Math.max(0, MIN_SPLASH_DURATION_MS - elapsed)

    const timer = setTimeout(() => {
      minTimeElapsedRef.current = true
      if (checksCompleteRef.current) {
        setSplashState('READY_TO_DISMISS')
      } else {
        setSplashState('MIN_TIME_ELAPSED')
      }
    }, remaining)

    return () => clearTimeout(timer)
  }, [])

  // ─── Animate progress bar ───────────────────────────────────────
  useEffect(() => {
    const totalSteps = SYSTEM_CHECKS.length
    const interval = setInterval(() => {
      setProgress((prev) => {
        // Calculate target based on completed checks
        const completedCount = checkItems.filter((c) => c.status === 'ok' || c.status === 'error').length
        const checksProgress = totalSteps > 0 ? (completedCount / totalSteps) * 85 : 0
        const timeProgress = minTimeElapsedRef.current ? 85 : ((Date.now() - splashStartRef.current) / MIN_SPLASH_DURATION_MS) * 85
        const target = Math.max(checksProgress, timeProgress)

        if (prev < target) {
          return Math.min(prev + 0.5, target)
        }
        return prev
      })
    }, 50)

    return () => clearInterval(interval)
  }, [checkItems])

  // ─── When both conditions met, set progress to 100% then fade out
  useEffect(() => {
    if (splashState === 'READY_TO_DISMISS') {
      setProgress(100)
      setSplashFading(true)
      const timer = setTimeout(() => setSplashVisible(false), 500)
      return () => clearTimeout(timer)
    }
  }, [splashState])

  // ─── Animated dots for "Загрузка данных..." ─────────────────────
  useEffect(() => {
    const interval = setInterval(() => {
      setLoadingDots((prev) => (prev + 1) % 4)
    }, 400)
    return () => clearInterval(interval)
  }, [])

  const renderTabContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return <DashboardTab />
      case 'transactions':
        return <TransactionsTab />
      case 'accounts':
        return <AccountsTab />
      case 'portfolio':
        return <PortfolioTab onOpenPlugins={openPlugins} />
      case 'budgets':
        return <BudgetsTab />
      case 'analytics':
        return <AnalyticsTab />
      case 'rates':
        return <CurrencyRatesTab />
      case 'settings':
        return (
          <SettingsTab
            key={settingsTarget ?? 'settings'}
            initialSubTab={settingsTarget}
            onOpenPortfolio={() => setActiveTab('portfolio')}
          />
        )
      default:
        return <DashboardTab />
    }
  }

  // ─── Maintenance screen: server is restoring from a backup ───────
  // app-viewport: полноэкранный слой начинается под панелью заголовка окна
  // Tauri (--finstat-titlebar-h, см. globals.css); в браузере смещения нет
  if (maintenanceMessage) {
    return (
      <div className="app-viewport fixed inset-0 flex items-center justify-center bg-background">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.25, 0.46, 0.45, 0.94] }}
          className="flex flex-col items-center gap-6 px-6 text-center"
        >
          <div className="relative flex size-16 items-center justify-center rounded-2xl bg-primary/10">
            <Database className="size-8 text-primary" />
            <motion.div
              className="absolute -inset-1 rounded-2xl border-2 border-primary/20"
              animate={{ rotate: 360 }}
              transition={{ duration: 3, repeat: Infinity, ease: 'linear' }}
              style={{ borderTopColor: 'transparent' }}
            />
          </div>
          <div className="space-y-2 max-w-sm">
            <h1 className="text-xl font-bold tracking-tight">
              Идёт восстановление из резервной копии
            </h1>
            <p className="text-sm text-muted-foreground">{maintenanceMessage}</p>
            <p className="text-xs text-muted-foreground/70">
              Это не сбой: приложение продолжит работу автоматически, когда восстановление
              завершится. Повторный вход не потребуется — сессия сохраняется.
            </p>
          </div>
          <motion.div
            className="size-6 rounded-full border-2 border-primary/30 border-t-primary"
            animate={{ rotate: 360 }}
            transition={{ duration: 0.9, repeat: Infinity, ease: 'linear' }}
          />
          <p className="text-[11px] text-muted-foreground/60 tabular-nums flex items-center gap-1.5">
            <RefreshCw className="size-3" />
            Проверяем сервер каждые несколько секунд…
          </p>
        </motion.div>
      </div>
    )
  }

  // ─── Show splash screen while hydrating OR during the 4s minimum
  if (!hydrated || splashVisible) {
    const hasError = checkItems.some((c) => c.status === 'error')
    const displayProgress = Math.round(progress)

    return (
      <div className={`app-viewport fixed inset-0 flex items-center justify-center bg-background transition-opacity duration-500 ${splashFading ? 'opacity-0' : 'opacity-100'}`}>
        <AnimatePresence>
          <motion.div
            key="splash"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.4, ease: [0.25, 0.46, 0.45, 0.94] }}
            className="flex flex-col items-center gap-10 px-6"
          >
            {/* Logo */}
            <motion.div
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.7, ease: [0.25, 0.46, 0.45, 0.94] }}
              className="flex flex-col items-center gap-4"
            >
              <div className="relative flex size-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-primary/70 text-primary-foreground shadow-lg shadow-primary/20">
                <Wallet className="size-7" strokeWidth={2.2} />
              </div>
              <div className="text-center">
                <h1 className="text-2xl font-bold tracking-tight">
                  Fin<span className="text-primary">Stat</span>
                </h1>
                <p className="text-[11px] text-muted-foreground mt-0.5 tracking-wide">
                  Финансовый трекер v0.27.3
                </p>
              </div>
            </motion.div>

            {/* Progress bar */}
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4, duration: 0.4 }}
              className="w-64 space-y-2"
            >
              <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-muted">
                {/* Gradient fill */}
                <motion.div
                  className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-primary/80 to-primary"
                  style={{ width: `${displayProgress}%` }}
                  transition={{ duration: 0.3, ease: 'easeOut' }}
                />
                {/* Shimmer effect */}
                {displayProgress > 0 && displayProgress < 100 && (
                  <motion.div
                    className="absolute inset-y-0 w-12 rounded-full bg-gradient-to-r from-transparent via-white/25 to-transparent"
                    animate={{ x: ['-48px', '300px'] }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: 'linear' }}
                  />
                )}
              </div>
              <div className="flex justify-between items-center">
                <span className="text-[10px] text-muted-foreground tabular-nums">{displayProgress}%</span>
              </div>
            </motion.div>

            {/* System check items */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.6, duration: 0.4 }}
              className="w-56 space-y-2.5"
            >
              {checkItems.map((item, i) => (
                <motion.div
                  key={item.label}
                  initial={{ opacity: 0, x: -6 }}
                  animate={
                    item.status !== 'pending'
                      ? { opacity: 1, x: 0 }
                      : { opacity: 0.3, x: 0 }
                  }
                  transition={{ delay: 0.1 * i, duration: 0.3, ease: 'easeOut' }}
                  className="flex items-center gap-2.5"
                >
                  {/* Status indicator */}
                  <div className="flex size-4 items-center justify-center">
                    {item.status === 'pending' && (
                      <div className="size-1.5 rounded-full bg-muted-foreground/30" />
                    )}
                    {item.status === 'checking' && (
                      <motion.div
                        className="size-3 rounded-full border-2 border-primary/40 border-t-primary"
                        animate={{ rotate: 360 }}
                        transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }}
                      />
                    )}
                    {item.status === 'ok' && (
                      <motion.div
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                          <motion.path
                            d="M2.5 7.5L5.5 10.5L11.5 3.5"
                            stroke="#22c55e"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            initial={{ pathLength: 0 }}
                            animate={{ pathLength: 1 }}
                            transition={{ duration: 0.3, ease: 'easeOut' }}
                          />
                        </svg>
                      </motion.div>
                    )}
                    {item.status === 'error' && (
                      <motion.div
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                          <motion.path
                            d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5"
                            stroke="#ef4444"
                            strokeWidth="2"
                            strokeLinecap="round"
                            initial={{ pathLength: 0 }}
                            animate={{ pathLength: 1 }}
                            transition={{ duration: 0.25, ease: 'easeOut' }}
                          />
                        </svg>
                      </motion.div>
                    )}
                  </div>

                  {/* Label */}
                  <span className={`text-xs ${item.status === 'pending' ? 'text-muted-foreground/50' : 'text-muted-foreground'}`}>
                    {item.label}
                  </span>

                  {/* Status text */}
                  <span className="ml-auto text-[10px] font-medium">
                    {item.status === 'ok' && <span className="text-green-500">OK</span>}
                    {item.status === 'checking' && <span className="text-primary/70">...</span>}
                    {item.status === 'error' && (
                      <span className="text-red-500">{item.error || 'Ошибка'}</span>
                    )}
                  </span>
                </motion.div>
              ))}
            </motion.div>

            {/* Integrity check recovery dialog */}
            {hasError && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-72 space-y-3 mt-2"
              >
                <div className="flex items-center justify-center gap-2">
                  <div className="flex size-8 items-center justify-center rounded-full bg-red-500/10">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                      <path d="M8 2L14.5 13H1.5L8 2Z" stroke="#ef4444" strokeWidth="1.5" strokeLinejoin="round"/>
                      <path d="M8 6.5V9.5" stroke="#ef4444" strokeWidth="1.5" strokeLinecap="round"/>
                      <circle cx="8" cy="11.5" r="0.75" fill="#ef4444"/>
                    </svg>
                  </div>
                  <p className="text-sm font-semibold text-red-500">Загрузка остановлена</p>
                </div>
                <p className="text-xs text-muted-foreground text-center">Обнаружены проблемы с базой данных. Приложение не может быть запущено. Выберите действие:</p>
                <div className="flex flex-col gap-2">
                  <button
                    onClick={() => setRestoreDialogOpen(true)}
                    className="text-xs font-medium text-primary hover:text-primary/80 transition-colors px-4 py-2 rounded-md border border-primary/30 hover:border-primary/50 w-full"
                  >
                    Восстановить из резервной копии
                  </button>
                  <button
                    onClick={() => {
                      // Retry checks (run integrity check again)
                      setCheckItems(SYSTEM_CHECKS.map((c) => ({ label: c.label, status: 'pending' as CheckItemStatus })))
                      setProgress(0)
                      checksCompleteRef.current = false
                      minTimeElapsedRef.current = false
                      hasErrorRef.current = false
                      splashStartRef.current = Date.now()
                      setSplashState('LOADING')
                    }}
                    className="text-xs font-medium text-amber-600 hover:text-amber-500 transition-colors px-4 py-2 rounded-md border border-amber-300/50 hover:border-amber-400/50 w-full"
                  >
                    Попробовать исправить автоматически
                  </button>
                  <button
                    disabled
                    className="text-xs font-medium text-muted-foreground/50 px-4 py-2 rounded-md border border-border/30 w-full cursor-not-allowed opacity-60"
                    title="Приложение заблокировано из-за ошибки. Восстановите данные или попробуйте автоисправление."
                  >
                    Приложение заблокировано
                  </button>
                </div>

                {/* Диалог восстановления (вход администратора + пароль, если сессии нет) */}
                <RestoreBackupDialog
                  open={restoreDialogOpen}
                  onOpenChange={setRestoreDialogOpen}
                  onRestored={handleRestoredOnStartup}
                />
              </motion.div>
            )}

            {/* Loading text with animated dots */}
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 1 }}
              className="text-[11px] text-muted-foreground/60 tabular-nums"
            >
              Загрузка данных{'.'.repeat(loadingDots)}
              <span className="invisible">...</span>
            </motion.p>
          </motion.div>
        </AnimatePresence>
      </div>
    )
  }

  // Show login screen if not authenticated (after splash dismisses)
  if (hydrated && !isAuthenticated) {
    return <LoginScreen />
  }

  // Show loading while data is being fetched from database
  if (isLoading) {
    return (
      <div className="app-viewport fixed inset-0 flex items-center justify-center bg-background">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.3 }}
          className="flex flex-col items-center gap-6"
        >
          <div className="relative flex size-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-primary/80 text-primary-foreground shadow-lg shadow-primary/25">
            <Wallet className="size-8" />
            <motion.div
              className="absolute -top-1 -left-1 -right-1 -bottom-1 rounded-2xl border-2 border-primary/20"
              animate={{ rotate: 360 }}
              transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
              style={{ borderTopColor: 'oklch(0.527 0.15 155.71)' }}
            />
          </div>
          <div className="text-center">
            <h1 className="text-xl font-bold tracking-tight">
              Fin<span className="text-primary">Stat</span>
            </h1>
            <p className="text-xs text-muted-foreground mt-1">Загрузка данных...</p>
          </div>
          {/* Pulsing dots */}
          <div className="flex gap-1.5">
            {[0, 1, 2].map((i) => (
              <motion.div
                key={i}
                className="size-1.5 rounded-full bg-primary"
                animate={{ opacity: [0.3, 1, 0.3] }}
                transition={{ duration: 1, repeat: Infinity, delay: i * 0.2 }}
              />
            ))}
          </div>
        </motion.div>
      </div>
    )
  }

  return (
    <>
      <AppLayout
        activeTab={activeTab}
        onTabChange={handleTabChange}
        onAddTransaction={handleAddTransaction}
        onExportJSON={handleExportJSON}
        onExportCSV={handleExportCSV}
        statusContent={statusContent}
      >
        {renderTabContent()}
      </AppLayout>

      {/* Global Add Transaction Dialog — opened from top header "Добавить" button */}
      <TransactionFormDialog
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        editingTransaction={null}
      />

      {/* Onboarding Modal — shown after first login */}
      <OnboardingModal
        open={hydrated && isAuthenticated && !onboardingCompleted}
        onClose={completeOnboarding}
      />
    </>
  )
}
