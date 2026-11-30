'use client'

import React, { useEffect, useState, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Wallet, AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'

// ─── Types ──────────────────────────────────────────────────────────
type SplashStage = 'init' | 'db-check' | 'loading' | 'preparing' | 'done' | 'error'
type ThemeMode = 'light' | 'dark'

interface DbCheckResult {
  success: boolean
  error?: string
  details?: string
}

interface SplashScreenProps {
  /** Called when the splash screen has finished its minimum display time and is ready to dismiss */
  onComplete: () => void
  /** Whether the app data has finished loading (hydrated + isLoading=false) */
  appReady: boolean
}

// ─── Stage configuration ────────────────────────────────────────────
const STAGES: { id: SplashStage; label: string; startMs: number; endMs: number }[] = [
  { id: 'init', label: 'Инициализация...', startMs: 0, endMs: 3000 },
  { id: 'db-check', label: 'Проверка базы данных...', startMs: 3000, endMs: 8000 },
  { id: 'loading', label: 'Загрузка данных...', startMs: 8000, endMs: 12000 },
  { id: 'preparing', label: 'Подготовка интерфейса...', startMs: 12000, endMs: 15000 },
]

const MIN_DISPLAY_MS = 15000
const FACT_ROTATION_MS = 6000

// ─── Helper: detect theme from localStorage or DOM ──────────────────
function detectTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark'
  // Check if next-themes has stored a theme preference
  const stored = localStorage.getItem('theme')
  if (stored === 'dark' || stored === 'light') return stored
  // Check the class on <html> element
  if (document.documentElement.classList.contains('dark')) return 'dark'
  // Check system preference
  if (window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark'
  return 'light'
}

// ─── Component ──────────────────────────────────────────────────────
export function SplashScreen({ onComplete, appReady }: SplashScreenProps) {
  const [stage, setStage] = useState<SplashStage>('init')
  const [progress, setProgress] = useState(0)
  const [dbCheckResult, setDbCheckResult] = useState<DbCheckResult | null>(null)
  const [dbCheckDone, setDbCheckDone] = useState(false)
  const startTimeRef = useRef<number>(Date.now())
  const canDismissRef = useRef(false)
  const [canDismiss, setCanDismiss] = useState(false)
  const errorRef = useRef(false)

  // ─── Theme detection ─────────────────────────────────────────────
  const [theme, setTheme] = useState<ThemeMode>('dark')

  useEffect(() => {
    setTheme(detectTheme())
  }, [])

  // ─── Financial facts ─────────────────────────────────────────────
  const [facts, setFacts] = useState<string[]>([])
  const [currentFactIndex, setCurrentFactIndex] = useState(0)
  const [factVisible, setFactVisible] = useState(true)
  const usedIndicesRef = useRef<Set<number>>(new Set())

  // Load facts on mount
  useEffect(() => {
    fetch('/financial-facts.json')
      .then((res) => res.json())
      .then((data) => {
        if (data.facts && Array.isArray(data.facts)) {
          setFacts(data.facts)
          // Pick a random starting index
          const startIdx = Math.floor(Math.random() * data.facts.length)
          setCurrentFactIndex(startIdx)
          usedIndicesRef.current.add(startIdx)
        }
      })
      .catch(() => {
        // Silently fail — facts are decorative
      })
  }, [])

  // Rotate facts
  useEffect(() => {
    if (facts.length === 0) return

    const interval = setInterval(() => {
      // Fade out
      setFactVisible(false)

      // After fade out, pick next fact and fade in
      setTimeout(() => {
        let nextIndex: number
        if (usedIndicesRef.current.size >= facts.length) {
          usedIndicesRef.current.clear()
        }
        do {
          nextIndex = Math.floor(Math.random() * facts.length)
        } while (usedIndicesRef.current.has(nextIndex) && usedIndicesRef.current.size < facts.length)

        usedIndicesRef.current.add(nextIndex)
        setCurrentFactIndex(nextIndex)
        setFactVisible(true)
      }, 400) // fade out duration
    }, FACT_ROTATION_MS)

    return () => clearInterval(interval)
  }, [facts])

  // ─── Progress & Stage timer ─────────────────────────────────────
  useEffect(() => {
    startTimeRef.current = Date.now()
    let animFrame: number

    const tick = () => {
      const elapsed = Date.now() - startTimeRef.current

      // Update progress (0 to 100 over MIN_DISPLAY_MS)
      const rawProgress = Math.min(100, (elapsed / MIN_DISPLAY_MS) * 100)
      setProgress(rawProgress)

      // Update stage based on elapsed time (only if not in error state)
      if (!errorRef.current) {
        const currentStage = STAGES.find(
          (s) => elapsed >= s.startMs && elapsed < s.endMs
        )
        if (currentStage) {
          setStage(currentStage.id)
        } else if (elapsed >= MIN_DISPLAY_MS) {
          setStage('done')
        }
      }

      // Check if minimum display time has passed
      if (elapsed >= MIN_DISPLAY_MS && !canDismissRef.current) {
        canDismissRef.current = true
        setCanDismiss(true)
      }

      animFrame = requestAnimationFrame(tick)
    }

    animFrame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(animFrame)
  }, [])

  // ─── Auto-dismiss when ready ────────────────────────────────────
  useEffect(() => {
    if (canDismiss && appReady && stage === 'done') {
      onComplete()
    }
  }, [canDismiss, appReady, stage, onComplete])

  // ─── DB Integrity Check (Stage 2) ──────────────────────────────
  useEffect(() => {
    if (stage === 'db-check' && !dbCheckDone) {
      setDbCheckDone(true)

      const checkDb = async () => {
        try {
          const res = await fetch('/api/data')
          if (!res.ok) {
            const errorText = `HTTP ${res.status}: ${res.statusText}`
            console.error('[FinFlow] DB integrity check failed:', errorText)
            setDbCheckResult({ success: false, error: 'Сервер вернул ошибку', details: errorText })
            errorRef.current = true
            setStage('error')
            return
          }

          const data = await res.json()

          // Check for API error response
          if (data.error) {
            console.error('[FinFlow] DB integrity check failed:', data.error)
            setDbCheckResult({ success: false, error: data.error, details: 'API вернул ошибку' })
            errorRef.current = true
            setStage('error')
            return
          }

          // Validate basic data structure
          const requiredArrays = ['accounts', 'transactions', 'categories']
          const missing = requiredArrays.filter((key) => !Array.isArray(data[key]))

          if (missing.length > 0) {
            const errorMsg = `Отсутствуют обязательные поля: ${missing.join(', ')}`
            console.error('[FinFlow] DB integrity check failed:', errorMsg)
            setDbCheckResult({
              success: false,
              error: 'Нарушена структура данных',
              details: errorMsg,
            })
            errorRef.current = true
            setStage('error')
            return
          }

          // All checks passed
          console.log('[FinFlow] DB integrity check passed')
          setDbCheckResult({ success: true })
        } catch (err) {
          const errorMsg = err instanceof Error ? err.message : 'Неизвестная ошибка'
          console.error('[FinFlow] DB integrity check failed:', errorMsg)
          setDbCheckResult({
            success: false,
            error: 'Не удалось подключиться к серверу',
            details: errorMsg,
          })
          errorRef.current = true
          setStage('error')
        }
      }

      checkDb()
    }
  }, [stage, dbCheckDone])

  // ─── Handle continue after error ────────────────────────────────
  const handleContinueAnyway = useCallback(() => {
    errorRef.current = false
    setStage('done')
    // If the app is already ready and minimum time has passed, dismiss immediately
    if (canDismiss && appReady) {
      onComplete()
    }
  }, [canDismiss, appReady, onComplete])

  // ─── Current status label ───────────────────────────────────────
  const statusLabel = STAGES.find((s) => s.id === stage)?.label ?? ''

  // ─── "FinFlow" letters for animated appearance ──────────────────
  const letters = 'FinFlow'.split('')

  // ─── Theme-dependent values ─────────────────────────────────────
  const isDark = theme === 'dark'

  const bgGradient = isDark
    ? 'from-slate-950 via-slate-900 to-slate-950'
    : 'from-amber-50/80 via-orange-50/60 to-amber-100/80'

  const gridColor = isDark
    ? 'oklch(1 0 0 / 30%)'
    : 'oklch(0.3 0.02 80 / 20%)'

  const textPrimary = isDark ? 'text-white' : 'text-slate-800'
  const textMuted = isDark ? 'text-white/50' : 'text-slate-500'
  const textFaint = isDark ? 'text-white/25' : 'text-slate-400'

  const progressBg = isDark ? 'bg-white/10' : 'bg-slate-200/60'
  const progressFill = isDark
    ? 'from-primary/80 to-primary'
    : 'from-primary/70 to-primary'

  const errorTextColor = isDark ? 'text-amber-400' : 'text-amber-600'
  const errorMutedText = isDark ? 'text-white/60' : 'text-slate-600'
  const errorFaintText = isDark ? 'text-white/30' : 'text-slate-400'
  const errorBtnClass = isDark
    ? 'border-white/20 text-white/70 hover:bg-white/10 hover:text-white'
    : 'border-slate-300 text-slate-600 hover:bg-slate-100 hover:text-slate-800'

  const factText = isDark ? 'text-white/35' : 'text-slate-400'

  // Glow orb colors
  const orb1Bg = isDark
    ? 'oklch(0.696 0.17 162.48)'
    : 'oklch(0.85 0.08 140)'
  const orb1Opacity = isDark ? 0.06 : 0.15
  const orb2Bg = isDark
    ? 'oklch(0.527 0.15 155.71)'
    : 'oklch(0.90 0.06 80)'
  const orb2Opacity = isDark ? 0.04 : 0.12

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden">
      {/* Theme-dependent gradient background */}
      <div className={`absolute inset-0 bg-gradient-to-br ${bgGradient}`} />

      {/* Subtle mesh/grid pattern overlay */}
      <div
        className="absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage: `linear-gradient(${gridColor} 1px, transparent 1px), linear-gradient(90deg, ${gridColor} 1px, transparent 1px)`,
          backgroundSize: '48px 48px',
        }}
      />

      {/* Decorative blurred shapes */}
      <div
        className="absolute -top-40 -right-40 h-[600px] w-[600px] rounded-full"
        style={{
          background: `radial-gradient(circle, ${orb1Bg} 0%, transparent 70%)`,
          filter: 'blur(80px)',
          opacity: orb1Opacity,
        }}
      />
      <div
        className="absolute -bottom-32 -left-32 h-[400px] w-[400px] rounded-full"
        style={{
          background: `radial-gradient(circle, ${orb2Bg} 0%, transparent 70%)`,
          filter: 'blur(60px)',
          opacity: orb2Opacity,
        }}
      />

      {/* Main content */}
      <div className="relative z-10 flex flex-col items-center px-6">
        {/* Logo */}
        <motion.div
          className="relative mb-8"
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.2, type: 'spring', stiffness: 200, damping: 15 }}
        >
          <div className="flex h-24 w-24 items-center justify-center rounded-3xl bg-gradient-to-br from-primary to-primary/70 shadow-2xl shadow-primary/30">
            <Wallet className="h-12 w-12 text-primary-foreground" />
          </div>
          {/* Glow effect */}
          <motion.div
            className="absolute inset-0 rounded-3xl bg-primary/20 blur-xl -z-10"
            animate={{ opacity: [0.3, 0.6, 0.3] }}
            transition={{ duration: 2.5, repeat: Infinity, ease: 'easeInOut' }}
          />
        </motion.div>

        {/* Animated "FinFlow" text */}
        <div className="flex mb-6">
          {letters.map((letter, i) => {
            const isFlow = i >= 3 // "Flow" part starts at index 3
            return (
              <motion.span
                key={i}
                className={`text-4xl font-bold tracking-tight ${isFlow ? 'text-primary' : textPrimary}`}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  delay: 0.4 + i * 0.08,
                  duration: 0.4,
                  ease: [0.22, 1, 0.36, 1],
                }}
              >
                {letter}
              </motion.span>
            )
          })}
        </div>

        {/* Status text */}
        <AnimatePresence mode="wait">
          {stage !== 'error' && statusLabel && (
            <motion.p
              key={stage}
              className={`text-sm ${textMuted} mb-6 h-5`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.3 }}
            >
              {statusLabel}
            </motion.p>
          )}
        </AnimatePresence>

        {/* Progress bar */}
        {stage !== 'error' && (
          <div className={`w-64 h-1 ${progressBg} rounded-full overflow-hidden mb-2`}>
            <motion.div
              className={`h-full bg-gradient-to-r ${progressFill} rounded-full`}
              style={{ width: `${progress}%` }}
              transition={{ duration: 0.1 }}
            />
          </div>
        )}

        {/* Percentage text */}
        {stage !== 'error' && (
          <motion.p
            className={`text-xs ${textFaint} mt-1 mb-6`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1 }}
          >
            {Math.round(progress)}%
          </motion.p>
        )}

        {/* Financial fact */}
        {stage !== 'error' && facts.length > 0 && (
          <div className="h-10 flex items-center justify-center max-w-md w-full mt-2">
            <motion.p
              className={`text-xs ${factText} text-center leading-relaxed`}
              animate={{ opacity: factVisible ? 1 : 0 }}
              transition={{ duration: 0.35, ease: 'easeInOut' }}
            >
              💡 {facts[currentFactIndex]}
            </motion.p>
          </div>
        )}

        {/* Error state */}
        <AnimatePresence>
          {stage === 'error' && dbCheckResult && (
            <motion.div
              className="flex flex-col items-center mt-2 max-w-sm"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
            >
              <div className={`flex items-center gap-2 mb-3 ${errorTextColor}`}>
                <AlertTriangle className="h-5 w-5" />
                <span className="text-sm font-medium">Обнаружены проблемы</span>
              </div>
              <p className={`text-sm ${errorMutedText} text-center mb-1`}>
                Обнаружены проблемы с базой данных. Некоторые данные могут быть повреждены.
              </p>
              {dbCheckResult.details && (
                <p className={`text-xs ${errorFaintText} text-center mb-4 font-mono`}>
                  {dbCheckResult.details}
                </p>
              )}
              <Button
                onClick={handleContinueAnyway}
                variant="outline"
                className={errorBtnClass}
              >
                Продолжить
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
