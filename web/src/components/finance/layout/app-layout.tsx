import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useTheme } from '@/components/providers/providers'
import { motion, AnimatePresence } from 'framer-motion'
import {
  LayoutDashboard,
  ArrowLeftRight,
  Wallet,
  BarChart3,
  Target,
  Settings,
  Sun,
  Moon,
  Download,
  Plus,
  MoreHorizontal,
  LogOut,
  FileJson,
  FileSpreadsheet,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  CircleDollarSign,
  CalendarDays,
  Clock,
  Info,
  KeyRound,
} from 'lucide-react'
import { useIsMobile } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { NotificationBell } from '@/components/finance/ui/notification-bell'
import { useAuthStore } from '@/lib/finance/auth-store'
import { ChangePasswordDialog } from '@/components/finance/auth/change-password-dialog'
import { OverlayScrollContainer } from '@/components/ui/overlay-scroll-container'

export type TabId = 'dashboard' | 'transactions' | 'accounts' | 'analytics' | 'budgets' | 'rates' | 'settings'

interface NavItem {
  id: TabId
  label: string
  icon: React.ComponentType<{ className?: string }>
  badge?: string
}

const ALL_NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Обзор', icon: LayoutDashboard },
  { id: 'transactions', label: 'Транзакции', icon: ArrowLeftRight },
  { id: 'accounts', label: 'Счета', icon: Wallet },
  { id: 'budgets', label: 'Бюджет', icon: Target },
  { id: 'analytics', label: 'Аналитика', icon: BarChart3 },
  { id: 'rates', label: 'Курсы валют', icon: CircleDollarSign },
]

const TAB_TITLES: Record<TabId, string> = {
  dashboard: 'Обзор',
  transactions: 'Транзакции',
  accounts: 'Счета',
  budgets: 'Бюджет',
  analytics: 'Аналитика',
  rates: 'Курсы валют',
  settings: 'Настройки',
}

/* ── Section labels for breadcrumb-like indicator ── */
const TAB_SECTIONS: Record<TabId, string> = {
  dashboard: 'Главная',
  transactions: 'Финансы',
  accounts: 'Финансы',
  budgets: 'Планирование',
  analytics: 'Аналитика',
  rates: 'Финансы',
  settings: 'Система',
}

interface AppLayoutProps {
  activeTab: TabId
  onTabChange: (tab: TabId) => void
  children: React.ReactNode
  onAddTransaction?: () => void
  onExportJSON?: () => void
  onExportCSV?: () => void
  statusContent?: React.ReactNode
}

/* ------------------------------------------------------------------ */
/*  Theme Toggle                                                       */
/* ------------------------------------------------------------------ */
function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = React.useState(false)

  React.useEffect(() => {
    setMounted(true)
  }, [])

  const isDark = mounted && theme === 'dark'
  const label = isDark ? 'Светлая тема' : 'Тёмная тема'

  if (!mounted) {
    return (
      <div className="flex size-9 items-center justify-center">
        <Sun className="size-4 text-muted-foreground" />
      </div>
    )
  }

  return (
    <button
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-muted-foreground transition-colors duration-200 hover:bg-accent/60 hover:text-foreground w-full sidebar-nav-item"
    >
      <span className="shrink-0">
        {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
      </span>
      <span className="text-xs font-medium">{label}</span>
    </button>
  )
}

/* ------------------------------------------------------------------ */
/*  Sidebar Footer Action Button                                       */
/* ------------------------------------------------------------------ */
function SidebarActionButton({
  icon: Icon,
  label,
  onClick,
  danger,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  onClick?: () => void
  danger?: boolean
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'group flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-all duration-200 w-full sidebar-nav-item',
        danger
          ? 'text-muted-foreground hover:bg-destructive/10 hover:text-destructive'
          : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span className="text-xs font-medium group-hover:opacity-100 opacity-90 transition-opacity duration-200">{label}</span>
    </button>
  )
}

/* ------------------------------------------------------------------ */
/*  Nav Items hook                                                     */
/* ------------------------------------------------------------------ */
function useNavItems() {
  const [currencyEnabled, setCurrencyEnabled] = React.useState(false)

  React.useEffect(() => {
    const check = () => {
      setCurrencyEnabled(localStorage.getItem('finstat-currency-enabled') === 'true')
    }
    check()
    window.addEventListener('storage', check)
    window.addEventListener('focus', check)
    return () => {
      window.removeEventListener('storage', check)
      window.removeEventListener('focus', check)
    }
  }, [])

  // Only show 'rates' tab when currency converter is enabled
  return React.useMemo(
    () => ALL_NAV_ITEMS.filter((item) => item.id !== 'rates' || currencyEnabled),
    [currencyEnabled]
  )
}

/* ------------------------------------------------------------------ */
/*  User Avatar                                                        */
/* ------------------------------------------------------------------ */
function UserAvatar() {
  const { userName } = useAuthStore()
  const initials = userName
    ? userName.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2)
    : 'U'

  return (
    <div className="flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-primary/80 to-primary text-primary-foreground text-xs font-bold shadow-sm shadow-primary/20 shrink-0">
      {initials}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Desktop Sidebar — Manually fixed, no shadcn Sidebar components     */
/* ------------------------------------------------------------------ */
function DesktopSidebar({
  activeTab,
  onTabChange,
  onExportJSON,
  onExportCSV,
}: {
  activeTab: TabId
  onTabChange: (tab: TabId) => void
  onExportJSON?: () => void
  onExportCSV?: () => void
}) {
  const navItems = useNavItems()
  const { logout, userName, isAdmin } = useAuthStore()
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const roleLabel = isAdmin ? 'Администратор' : 'Пользователь'

  const handleLogout = () => {
    void logout()
    // Do NOT use window.location.reload() — it causes full app restart
    // The auth store's isAuthenticated=false will trigger login screen via page.tsx
  }

  return (
    <aside className="fixed bottom-0 left-0 top-[var(--finstat-titlebar-h)] z-30 flex w-[216px] flex-col border-r border-border/50 bg-sidebar overflow-hidden sidebar-gradient">
      {/* Full-width accent stripe at top */}
      <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-primary/80 via-primary to-primary/60 z-10" />

      {/* ───── Header: Logo + Brand ───── */}
      <div className="px-3 py-4 shrink-0">
        <div className="flex items-center gap-3">
          <div className="relative flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/80 text-primary-foreground shadow-md shadow-primary/25 shrink-0 logo-glow">
            <Wallet className="size-4.5" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-base font-bold tracking-tight leading-none">
              Fin<span className="text-primary">Stat</span>
            </span>
            <span className="text-[10px] text-muted-foreground font-medium leading-none mt-0.5">
              Финансовый трекер
            </span>
          </div>
        </div>
      </div>

      <Separator className="mx-3 w-auto opacity-50" />

      {/* ───── Main Navigation ───── */}
      <OverlayScrollContainer className="flex-1" contentClassName="px-2 py-3 overflow-x-hidden">
        <div className="mb-1">
          <span className="text-[10px] text-muted-foreground/50 uppercase tracking-widest font-semibold px-2 mb-1 block">
            Навигация
          </span>
        </div>
        <ul className="flex w-full min-w-0 flex-col gap-0.5">
          {navItems.map((item) => {
            const Icon = item.icon
            const isActive = activeTab === item.id
            return (
              <li key={item.id} className="group/menu-item relative">
                <button
                  onClick={() => onTabChange(item.id)}
                  className={cn(
                    'relative flex w-full items-center gap-2.5 overflow-hidden rounded-lg px-2.5 py-2.5 text-left text-sm outline-none transition-all duration-200 sidebar-nav-item',
                    isActive
                      ? 'bg-primary/10 text-primary font-semibold'
                      : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                  )}
                >
                  {/* Active indicator bar */}
                  {isActive && (
                    <div
                      className="absolute left-0 top-1/2 -translate-y-1/2 h-7 w-[3px] rounded-r-full bg-gradient-to-b from-primary via-primary/90 to-primary/70"
                    />
                  )}

                  {/* Hover glow effect */}
                  <div className="absolute inset-0 rounded-lg opacity-0 group-hover/menu-item:opacity-100 transition-opacity duration-300 bg-gradient-to-r from-primary/[0.03] to-transparent pointer-events-none" />

                  <Icon
                    className={cn(
                      'shrink-0 relative z-10 transition-all duration-200',
                      isActive ? 'text-primary size-5' : 'size-4'
                    )}
                  />
                  <span className="relative z-10 truncate">{item.label}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </OverlayScrollContainer>

      {/* ───── Footer: Actions ───── */}
      <div className="px-2 pb-3 pt-1 shrink-0">
        <Separator className="mb-2 opacity-50" />

        {/* Data actions row */}
        <div className="space-y-0.5 mb-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-all duration-200 w-full text-muted-foreground hover:bg-accent/60 hover:text-foreground sidebar-nav-item">
                <Download className="size-4 shrink-0" />
                <span className="text-xs font-medium">Экспорт</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="start" className="w-44">
              <DropdownMenuItem onClick={onExportJSON} className="gap-2">
                <FileJson className="size-3.5 text-muted-foreground" />
                <span>Экспорт JSON</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onExportCSV} className="gap-2">
                <FileSpreadsheet className="size-3.5 text-muted-foreground" />
                <span>Экспорт CSV</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <Separator className="opacity-30 mb-1" />

        {/* Settings + Theme */}
        <div className="space-y-0.5">
          <SidebarActionButton
            icon={Settings}
            label="Настройки"
            onClick={() => onTabChange('settings')}
          />
          <ThemeToggle />
        </div>

        <Separator className="opacity-30 mb-1" />

        {/* Profile section — user menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="flex items-center gap-2 px-2.5 py-2 w-full rounded-lg text-left transition-colors hover:bg-accent/60"
              title="Меню пользователя"
            >
              <UserAvatar />
              <div className="flex flex-col min-w-0 flex-1">
                <span className="text-xs font-semibold truncate leading-none">
                  {userName || 'Пользователь'}
                </span>
                <span className="text-[10px] text-muted-foreground leading-none mt-1">
                  {roleLabel}
                </span>
              </div>
              <ChevronUp className="size-3.5 text-muted-foreground shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-56">
            <DropdownMenuLabel>
              <div className="flex flex-col min-w-0">
                <span className="text-sm font-semibold truncate">
                  {userName || 'Пользователь'}
                </span>
                <span className="text-xs font-normal text-muted-foreground">
                  {roleLabel}
                </span>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setChangePasswordOpen(true)} className="gap-2">
              <KeyRound className="size-3.5 text-muted-foreground" />
              <span>Сменить пароль</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={handleLogout}
              className="gap-2 text-destructive focus:text-destructive focus:bg-destructive/10"
            >
              <LogOut className="size-3.5" />
              <span>Выйти</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <ChangePasswordDialog open={changePasswordOpen} onOpenChange={setChangePasswordOpen} />
      </div>
    </aside>
  )
}

/* ------------------------------------------------------------------ */
/*  Mobile Bottom Bar                                                  */
/* ------------------------------------------------------------------ */
function MobileBottomBar({
  activeTab,
  onTabChange,
}: {
  activeTab: TabId
  onTabChange: (tab: TabId) => void
}) {
  const [moreOpen, setMoreOpen] = React.useState(false)
  const navItems = useNavItems()

  // Primary items always shown; secondary items go to "Ещё"
  const PRIMARY_IDS: TabId[] = ['dashboard', 'transactions', 'analytics']
  const secondaryItems = navItems.filter((item) => !PRIMARY_IDS.includes(item.id))
  const primaryItems = navItems.filter((item) => PRIMARY_IDS.includes(item.id))

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 border-t border-border/30 bg-card/50 backdrop-blur-2xl mobile-bottom-bar pb-safe shadow-[0_-4px_20px_-4px_oklch(0_0_0/0.06)] dark:shadow-[0_-4px_20px_-4px_oklch(0_0_0/0.2)]">
      <nav className="flex items-center justify-around px-1 py-1 max-w-[480px] mx-auto">
        {primaryItems.map((item) => {
          const Icon = item.icon
          const isActive = activeTab === item.id
          return (
            <button
              key={item.id}
              onClick={() => { onTabChange(item.id); setMoreOpen(false) }}
              className={cn(
                'relative flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl transition-all duration-200 min-w-[52px] mobile-tab-press',
                isActive
                  ? 'text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {isActive && (
                <motion.div
                  layoutId="mobile-tab-indicator"
                  className="absolute -top-1 left-1/2 -translate-x-1/2 h-[3px] w-8 rounded-full bg-primary"
                  transition={{
                    type: 'spring',
                    stiffness: 350,
                    damping: 30,
                  }}
                />
              )}
              <Icon className="size-5" />
              <span className="text-[10px] font-medium leading-tight">
                {item.label}
              </span>
            </button>
          )
        })}

        {/* "Ещё" dropdown for secondary items */}
        <div className="relative">
          <button
            onClick={() => setMoreOpen(!moreOpen)}
            className={cn(
              'relative flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl transition-all duration-200 min-w-[52px] mobile-tab-press',
              secondaryItems.some((item) => item.id === activeTab)
                ? 'text-primary'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {secondaryItems.some((item) => item.id === activeTab) && (
              <motion.div
                layoutId="mobile-tab-indicator"
                className="absolute -top-1 left-1/2 -translate-x-1/2 h-[3px] w-8 rounded-full bg-primary"
                transition={{
                  type: 'spring',
                  stiffness: 350,
                  damping: 30,
                }}
              />
            )}
            <MoreHorizontal className="size-5" />
            <span className="text-[10px] font-medium leading-tight">
              Ещё
            </span>
          </button>

          {/* Dropdown menu */}
          <AnimatePresence>
            {moreOpen && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.95 }}
                transition={{ duration: 0.15 }}
                className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 rounded-xl border border-border/50 bg-card shadow-lg overflow-hidden min-w-[160px]"
              >
                {secondaryItems.map((item) => {
                  const Icon = item.icon
                  const isActive = activeTab === item.id
                  return (
                    <button
                      key={item.id}
                      onClick={() => { onTabChange(item.id); setMoreOpen(false) }}
                      className={cn(
                        'flex items-center gap-2.5 w-full px-4 py-3 text-sm transition-colors',
                        isActive
                          ? 'bg-primary/10 text-primary font-medium'
                          : 'text-foreground hover:bg-muted/50'
                      )}
                    >
                      <Icon className="size-4" />
                      <span>{item.label}</span>
                    </button>
                  )
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </nav>

      {/* Backdrop to close dropdown */}
      <AnimatePresence>
        {moreOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[-1]"
            onClick={() => setMoreOpen(false)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Content Header                                                     */
/* ------------------------------------------------------------------ */
function ContentHeader({
  activeTab,
  onAddTransaction,
  onExportJSON,
  onExportCSV,
  isMobile,
  statusContent,
}: {
  activeTab: TabId
  onAddTransaction?: () => void
  onExportJSON?: () => void
  onExportCSV?: () => void
  isMobile: boolean
  statusContent?: React.ReactNode
}) {
  return (
    <header className="sticky top-0 z-20 flex items-center justify-between border-b border-border/30 bg-background px-4 md:px-6 h-14 relative shadow-[0_1px_3px_0_oklch(0_0_0/0.04)] dark:shadow-[0_1px_3px_0_oklch(0_0_0/0.2)]">
      <div className="flex items-center gap-2.5">
        {/* Breadcrumb-like section indicator */}
        {!isMobile && (
          <div className="flex items-center gap-1.5 text-muted-foreground/60">
            <span className="text-xs font-medium">{TAB_SECTIONS[activeTab]}</span>
            <ChevronRight className="size-3" />
          </div>
        )}
        <AnimatePresence mode="wait">
          <motion.h1
            key={activeTab}
            initial={{ opacity: 0, y: -3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 3 }}
            transition={{ duration: 0.25, ease: [0.25, 0.46, 0.45, 0.94] }}
            className="text-lg font-semibold tracking-tight"
          >
            {TAB_TITLES[activeTab]}
          </motion.h1>
        </AnimatePresence>
      </div>
      <div className="flex items-center gap-2">
        {/* Status content from active tab */}
        {statusContent && (
          <div className="flex items-center gap-2 mr-2">
            {statusContent}
          </div>
        )}
        {!isMobile && <NotificationBell />}
        {isMobile && (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                >
                  <Download className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={onExportJSON}>
                  <FileJson className="mr-2 size-3.5" />
                  Экспорт JSON
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onExportCSV}>
                  <FileSpreadsheet className="mr-2 size-3.5" />
                  Экспорт CSV
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
        <Button
          size="sm"
          onClick={onAddTransaction}
          className="gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm shadow-primary/20"
        >
          <Plus className="size-3.5" />
          {!isMobile && 'Добавить'}
        </Button>
      </div>
    </header>
  )
}

/* ------------------------------------------------------------------ */
/*  Status Bar — Bottom bar with calendar, period, clock               */
/* ------------------------------------------------------------------ */

const RU_MONTHS_SHORT = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек']
const RU_MONTHS_FULL = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']

function StatusBar() {
  // ─── Clock state ───
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  // ─── Clock formatting ───
  const dateStr = now.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })
  const timeStr = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

  return (
    <footer className="sticky bottom-0 z-20 flex items-center justify-between border-t border-border/30 bg-card/50 backdrop-blur-2xl px-4 h-9 select-none shadow-[0_-2px_12px_-2px_oklch(0_0_0/0.05)] dark:shadow-[0_-2px_12px_-2px_oklch(0_0_0/0.2)] status-bar-glass">
      {/* Left spacer */}
      <div className="flex items-center gap-3" />

      {/* Center spacer */}
      <div className="flex-1" />

      {/* Right: Clock & Date */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums font-medium">
        <CalendarDays className="size-3.5" />
        <span>{dateStr}</span>
        <span className="text-border">|</span>
        <Clock className="size-3.5" />
        <span>{timeStr}</span>
      </div>
    </footer>
  )
}

/* ------------------------------------------------------------------ */
/*  Main Layout Component                                              */
/* ------------------------------------------------------------------ */
export function AppLayout({
  activeTab,
  onTabChange,
  children,
  onAddTransaction,
  onExportJSON,
  onExportCSV,
  statusContent,
}: AppLayoutProps) {
  const isMobile = useIsMobile()

  if (isMobile) {
    return (
      <TooltipProvider delayDuration={200}>
        {/* Оболочка фиксированной высоты: документ не прокручивается, прокручивается
            только область содержимого (R5-3b) */}
        <div className="flex h-svh flex-col overflow-hidden bg-background pt-[var(--finstat-titlebar-h)]">
          <ContentHeader
            activeTab={activeTab}
            onAddTransaction={onAddTransaction}
            onExportJSON={onExportJSON}
            onExportCSV={onExportCSV}
            isMobile={isMobile}
            statusContent={statusContent}
          />
          <main className="min-h-0 flex-1 overflow-hidden">
            <OverlayScrollContainer className="h-full" contentClassName="px-4 md:px-0 pb-20">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.25, ease: [0.25, 0.46, 0.45, 0.94] }}
                  className="h-full"
                >
                  {children}
                </motion.div>
              </AnimatePresence>
            </OverlayScrollContainer>
          </main>
          <MobileBottomBar activeTab={activeTab} onTabChange={onTabChange} />
        </div>
      </TooltipProvider>
    )
  }

  return (
    <TooltipProvider delayDuration={200}>
      {/* Оболочка фиксированной высоты: документ не прокручивается (R5-3b) */}
      <div className="flex h-svh overflow-hidden pt-[var(--finstat-titlebar-h)]">
        {/* Fixed sidebar */}
        <DesktopSidebar
          activeTab={activeTab}
          onTabChange={onTabChange}
          onExportJSON={onExportJSON}
          onExportCSV={onExportCSV}
        />

        {/* Колонка содержимого: min-w-0 — сжимается вместо того, чтобы расширять окно
            (иначе документ прокручивается по горизонтали и содержимое уезжает под панель) */}
        <div className="flex min-w-0 flex-1 flex-col ml-[216px]">
          <ContentHeader
            activeTab={activeTab}
            onAddTransaction={onAddTransaction}
            onExportJSON={onExportJSON}
            onExportCSV={onExportCSV}
            isMobile={isMobile}
            statusContent={statusContent}
          />
          <main className="min-h-0 flex-1 overflow-hidden">
            {/* Настройки: своя закреплённая панель вкладок — верхний отступ убран, чтобы панель
                прилипала к верху области прокрутки; остальным вкладкам — обычный отступ (R5-3b) */}
            <OverlayScrollContainer
              className="h-full"
              contentClassName={activeTab === 'settings' ? 'px-4 md:px-6 pb-2' : 'p-4 md:p-6 pb-2'}
            >
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.25, ease: [0.25, 0.46, 0.45, 0.94] }}
                >
                  {children}
                </motion.div>
              </AnimatePresence>
            </OverlayScrollContainer>
          </main>
          <StatusBar />
        </div>
      </div>
    </TooltipProvider>
  )
}
