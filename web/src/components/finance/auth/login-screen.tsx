import React, { useState } from 'react'
import { motion } from 'framer-motion'
import {
  Wallet,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  Loader2,
  UserPlus,
  User,
  Import,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { importLegacyDatabase, isDesktop, ApiError } from '@/lib/finance/api'
import { useAuthStore } from '@/lib/finance/auth-store'

type LoginMode = 'login' | 'register'

export function LoginScreen() {
  const { isFirstLaunch, register, login, loadAuth, isLoading } = useAuthStore()
  const [mode, setMode] = useState<LoginMode>('login')
  const [name, setName] = useState('')
  const [password, setPasswordValue] = useState('')
  const [confirmPassword, setConfirmPasswordValue] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [error, setError] = useState('')
  const [isShaking, setIsShaking] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  // Импорт базы прежней версии (только в приложении): подтверждение и результат
  const [isImportConfirmOpen, setIsImportConfirmOpen] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [notice, setNotice] = useState('')

  // Первый запуск — создание учётной записи администратора (первая запись
  // получает роль администратора на сервере), иначе вход или регистрация
  const isCreateAdmin = isFirstLaunch
  const isCreating = isCreateAdmin || mode === 'register'

  const handleCreateAccount = async () => {
    const trimmedName = name.trim()
    if (trimmedName.length < 2 || trimmedName.length > 40) {
      setError('Имя должно содержать от 2 до 40 символов')
      triggerShake()
      return
    }
    if (password.length < 8) {
      setError('Пароль должен содержать минимум 8 символов')
      triggerShake()
      return
    }
    if (password !== confirmPassword) {
      setError('Пароли не совпадают')
      triggerShake()
      return
    }
    setIsSubmitting(true)
    const result = await register(trimmedName, password)
    setIsSubmitting(false)
    if (!result.ok) {
      setError(result.error || 'Не удалось создать запись')
      triggerShake()
    }
  }

  const handleLogin = async () => {
    if (name.trim().length === 0) {
      setError('Введите имя')
      triggerShake()
      return
    }
    if (password.length === 0) {
      setError('Введите пароль')
      triggerShake()
      return
    }
    setIsSubmitting(true)
    const result = await login(name.trim(), password)
    setIsSubmitting(false)
    if (!result.ok) {
      setError(result.error || 'Неверное имя или пароль')
      triggerShake()
    }
  }

  const handleSubmit = () => {
    if (isCreating) {
      void handleCreateAccount()
    } else {
      void handleLogin()
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSubmit()
    }
  }

  const triggerShake = () => {
    setIsShaking(true)
    setTimeout(() => setIsShaking(false), 600)
  }

  const clearError = () => {
    if (error) setError('')
  }

  const clearForm = () => {
    setName('')
    setPasswordValue('')
    setConfirmPasswordValue('')
  }

  // Импорт базы прежней версии: файл выбирает диалог десктопа. Успех — база
  // приложения заменена, данных первого запуска больше нет: обновляем состояние
  // входа и остаёмся на экране входа под учётной записью прежней версии.
  // Отмена выбора файла — null: просто закрываем подтверждение.
  const handleImportConfirm = async () => {
    setIsImporting(true)
    setError('')
    try {
      const result = await importLegacyDatabase()
      if (result) {
        setNotice(
          `База прежней версии импортирована: пользователей ${result.users}, ` +
            `счетов ${result.accounts}, операций ${result.transactions}. ` +
            'Войдите под учётной записью прежней версии'
        )
        setMode('login')
        clearForm()
        await loadAuth()
      }
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : 'Не удалось импортировать базу прежней версии'
      )
      triggerShake()
    } finally {
      setIsImporting(false)
      setIsImportConfirmOpen(false)
    }
  }

  const handleSwitchToRegister = () => {
    setMode('register')
    clearForm()
    setError('')
  }

  const handleBackToLogin = () => {
    setMode('login')
    clearForm()
    setError('')
  }

  if (isLoading) {
    return (
      // app-viewport: слой начинается под панелью заголовка окна Tauri
      // (--finflow-titlebar-h, см. globals.css); в браузере смещения нет
      <div className="app-viewport fixed inset-0 flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="h-16 w-16 rounded-2xl bg-primary/10 animate-pulse" />
          <div className="h-4 w-32 bg-muted rounded animate-pulse" />
        </div>
      </div>
    )
  }

  return (
    <div className="app-viewport fixed inset-0 z-50 flex items-center justify-center overflow-hidden">
      {/* Deep gradient background */}
      <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-teal-950 to-slate-950 dark:from-slate-950 dark:via-teal-950/80 dark:to-slate-950" />

      {/* Subtle mesh/grid pattern overlay */}
      <div
        className="absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage: `linear-gradient(oklch(1 0 0 / 30%) 1px, transparent 1px), linear-gradient(90deg, oklch(1 0 0 / 30%) 1px, transparent 1px)`,
          backgroundSize: '48px 48px',
        }}
      />

      {/* Static decorative blurred shape in the corner */}
      <div
        className="absolute -top-40 -right-40 h-[600px] w-[600px] rounded-full opacity-[0.07]"
        style={{
          background: 'radial-gradient(circle, oklch(0.696 0.17 162.48) 0%, transparent 70%)',
          filter: 'blur(80px)',
        }}
      />
      <div
        className="absolute -bottom-32 -left-32 h-[400px] w-[400px] rounded-full opacity-[0.05]"
        style={{
          background: 'radial-gradient(circle, oklch(0.527 0.15 155.71) 0%, transparent 70%)',
          filter: 'blur(60px)',
        }}
      />

      {/* Login Card */}
      <motion.div
        initial={{ opacity: 0, y: 30, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 w-full max-w-md mx-4"
      >
        <motion.div
          animate={isShaking ? { x: [0, -12, 12, -8, 8, -4, 4, 0] } : { x: 0 }}
          transition={{ duration: 0.5 }}
          className="glass-card-dark rounded-2xl p-8 sm:p-10 shadow-2xl"
        >
          {/* Logo & Title */}
          <motion.div
            className="flex flex-col items-center mb-8"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2, duration: 0.5 }}
          >
            <motion.div
              className="relative mb-5"
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ delay: 0.3, type: 'spring', stiffness: 200, damping: 15 }}
            >
              <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-primary/70 shadow-lg shadow-primary/25">
                <Wallet className="h-10 w-10 text-primary-foreground" />
              </div>
              {/* Subtle glow effect */}
              <div className="absolute inset-0 rounded-2xl bg-primary/20 blur-xl -z-10" />
            </motion.div>

            <motion.h1
              className="text-3xl font-bold tracking-tight text-white"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.4 }}
            >
              FinFlow
            </motion.h1>
            <motion.p
              className="mt-2 text-sm text-white/50 text-center"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.5 }}
            >
              {isCreateAdmin
                ? 'Создайте учётную запись администратора'
                : mode === 'register'
                  ? 'Создайте новую учётную запись'
                  : 'Введите имя и пароль для входа'}
            </motion.p>
          </motion.div>

          {/* Form */}
          <motion.div
            className="space-y-4"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.6, duration: 0.4 }}
          >
            {isCreating && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                transition={{ delay: 0.7, duration: 0.3 }}
              >
                <div className="flex items-center gap-2 mb-4 p-3 rounded-lg bg-primary/10 border border-primary/20">
                  <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
                  <span className="text-xs text-white/60">
                    {isCreateAdmin
                      ? 'Первая учётная запись получает роль администратора'
                      : 'Пароль защитит ваши финансовые данные'}
                  </span>
                </div>
              </motion.div>
            )}

            {/* Name field */}
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              transition={{ delay: 0.7, duration: 0.3 }}
            >
              <label className="text-sm font-medium text-white/80 mb-1.5 block">
                Имя
              </label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/30" />
                <Input
                  type="text"
                  placeholder="Ваше имя"
                  value={name}
                  onChange={(e) => { setName(e.target.value); clearError() }}
                  onKeyDown={handleKeyDown}
                  className="pl-10 h-11 bg-white/5 border-white/10 text-white placeholder:text-white/25 focus:border-primary/50 focus:ring-primary/20"
                  autoComplete="username"
                  autoFocus
                />
              </div>
            </motion.div>

            {/* Password field */}
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              transition={{ delay: 0.7, duration: 0.3 }}
            >
              <label className="text-sm font-medium text-white/80 mb-1.5 block">
                Пароль
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/30" />
                <Input
                  type={showPassword ? 'text' : 'password'}
                  placeholder={isCreating ? 'Придумайте пароль' : 'Введите пароль'}
                  value={password}
                  onChange={(e) => { setPasswordValue(e.target.value); clearError() }}
                  onKeyDown={handleKeyDown}
                  className="pl-10 pr-10 h-11 bg-white/5 border-white/10 text-white placeholder:text-white/25 focus:border-primary/50 focus:ring-primary/20"
                  autoComplete={isCreating ? 'new-password' : 'current-password'}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60 transition-colors"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </motion.div>

            {/* Confirm password field — only for account creation */}
            {isCreating && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                transition={{ delay: 0.7, duration: 0.3 }}
              >
                <label className="text-sm font-medium text-white/80 mb-1.5 block">
                  Подтвердите пароль
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/30" />
                  <Input
                    type={showConfirmPassword ? 'text' : 'password'}
                    placeholder="Повторите пароль"
                    value={confirmPassword}
                    onChange={(e) => { setConfirmPasswordValue(e.target.value); clearError() }}
                    onKeyDown={handleKeyDown}
                    className="pl-10 pr-10 h-11 bg-white/5 border-white/10 text-white placeholder:text-white/25 focus:border-primary/50 focus:ring-primary/20"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60 transition-colors"
                    tabIndex={-1}
                  >
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </motion.div>
            )}

            {/* Error message */}
            {error && (
              <motion.p
                initial={{ opacity: 0, y: -5 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-sm text-red-400 font-medium text-center"
              >
                {error}
              </motion.p>
            )}

            {/* Сообщение о результате импорта базы прежней версии */}
            {!error && notice && (
              <motion.p
                initial={{ opacity: 0, y: -5 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-sm text-primary font-medium text-center"
              >
                {notice}
              </motion.p>
            )}

            {/* Submit button */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.8 }}
            >
              <Button
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="w-full h-11 text-base font-semibold shadow-lg shadow-primary/20 hover:shadow-primary/30 transition-shadow"
                size="lg"
              >
                {isSubmitting ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  isCreateAdmin ? 'Начать' : mode === 'register' ? 'Создать запись' : 'Войти'
                )}
              </Button>
            </motion.div>

            {/* Register / Back to Login button */}
            {!isFirstLaunch && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.9 }}
                className="pt-1"
              >
                {mode === 'register' ? (
                  <Button
                    variant="ghost"
                    onClick={handleBackToLogin}
                    className="w-full text-white/40 hover:text-white/70 hover:bg-white/5"
                  >
                    Вернуться к входу
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    onClick={handleSwitchToRegister}
                    className="w-full text-white/40 hover:text-white/70 hover:bg-white/5 gap-2"
                  >
                    <UserPlus className="size-4" />
                    Создать запись
                  </Button>
                )}
              </motion.div>
            )}

            {/* Импорт базы прежней версии: только на экране первого запуска и
                только в приложении — в браузере прежней базы нет */}
            {isCreateAdmin && isDesktop() && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.9 }}
                className="pt-1"
              >
                <Button
                  variant="ghost"
                  onClick={() => { setIsImportConfirmOpen(true) }}
                  disabled={isSubmitting || isImporting}
                  className="w-full text-white/40 hover:text-white/70 hover:bg-white/5 gap-2"
                >
                  <Import className="size-4" />
                  Импортировать из прежней версии
                </Button>
              </motion.div>
            )}
          </motion.div>

          {/* Footer */}
          <motion.p
            className="mt-6 text-xs text-white/25 text-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1 }}
          >
            Данные хранятся локально в базе данных SQLite
          </motion.p>
        </motion.div>
      </motion.div>

      {/* Подтверждение импорта базы прежней версии */}
      <AlertDialog
        open={isImportConfirmOpen}
        onOpenChange={(open) => { if (!isImporting) setIsImportConfirmOpen(open) }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Импортировать базу прежней версии?</AlertDialogTitle>
            <AlertDialogDescription>
              Выберите файл базы прежней версии FinFlow (custom.db). Пустая база
              приложения будет заменена данными прежней версии: учётные записи,
              счета и операции сохранятся. Вход после импорта — под учётной
              записью и паролем прежней версии. Исходный файл не изменяется,
              действие нельзя отменить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isImporting}>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); void handleImportConfirm() }}
              disabled={isImporting}
            >
              {isImporting && <Loader2 className="size-3.5 mr-1 animate-spin" />}
              Выбрать файл и импортировать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
