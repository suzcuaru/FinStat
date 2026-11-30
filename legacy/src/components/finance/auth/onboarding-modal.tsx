'use client'

import React, { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Wallet, Landmark, PieChart, TrendingUp, Sparkles, ChevronRight, ChevronLeft, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/lib/finance/auth-store'

const ONBOARDING_STEPS = [
  {
    icon: Wallet,
    title: 'Добро пожаловать в FinFlow!',
    description:
      'FinFlow — ваш персональный финансовый менеджер. Отслеживайте доходы и расходы, управляйте бюджетами и достигайте финансовых целей — всё в одном приложении.',
    color: 'from-primary to-primary/70',
    bgGlow: 'bg-primary/15',
  },
  {
    icon: Landmark,
    title: 'Управление счетами',
    description:
      'Добавляйте банковские счета, карты, наличные и накопления. Отслеживайте баланс каждого счёта и импортируйте выписки из банка Тинькофф.',
    color: 'from-blue-500 to-blue-600',
    bgGlow: 'bg-blue-500/15',
  },
  {
    icon: PieChart,
    title: 'Транзакции и бюджет',
    description:
      'Записывайте все доходы и расходы. Устанавливайте лимиты по категориям и следите за тем, чтобы не выходить за рамки бюджета.',
    color: 'from-amber-500 to-orange-500',
    bgGlow: 'bg-amber-500/15',
  },
  {
    icon: TrendingUp,
    title: 'Аналитика и цели',
    description:
      'Изучайте графики и диаграммы, чтобы понять свои финансовые привычки. Ставьте финансовые цели и настраивайте повторяющиеся транзакции для автоматизации.',
    color: 'from-emerald-500 to-teal-500',
    bgGlow: 'bg-emerald-500/15',
  },
  {
    icon: Sparkles,
    title: 'Начните прямо сейчас',
    description:
      'Импортируйте данные из JSON, CSV или PDF-выписки. Настройте категории под себя. Наслаждайтесь полным контролем над своими финансами!',
    color: 'from-purple-500 to-violet-500',
    bgGlow: 'bg-purple-500/15',
  },
]

interface OnboardingModalProps {
  open: boolean
  onClose: () => void
}

export function OnboardingModal({ open, onClose }: OnboardingModalProps) {
  const [currentStep, setCurrentStep] = useState(0)
  const { completeOnboarding } = useAuthStore()
  const [direction, setDirection] = useState(1)

  const step = ONBOARDING_STEPS[currentStep]
  const Icon = step.icon
  const isFirst = currentStep === 0
  const isLast = currentStep === ONBOARDING_STEPS.length - 1

  const goNext = () => {
    if (isLast) {
      completeOnboarding()
      onClose()
    } else {
      setDirection(1)
      setCurrentStep((prev) => prev + 1)
    }
  }

  const goPrev = () => {
    if (!isFirst) {
      setDirection(-1)
      setCurrentStep((prev) => prev - 1)
    }
  }

  const handleSkip = () => {
    completeOnboarding()
    onClose()
  }

  const slideVariants = {
    enter: (dir: number) => ({
      x: dir > 0 ? 80 : -80,
      opacity: 0,
    }),
    center: {
      x: 0,
      opacity: 1,
    },
    exit: (dir: number) => ({
      x: dir > 0 ? -80 : 80,
      opacity: 0,
    }),
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <motion.div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={handleSkip}
      />

      {/* Modal */}
      <motion.div
        className="relative z-10 w-full max-w-lg mx-4"
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.9, y: 20 }}
        transition={{ type: 'spring', stiffness: 300, damping: 25 }}
      >
        <div className="glass-card rounded-2xl p-8 sm:p-10 shadow-2xl overflow-hidden relative">
          {/* Skip button */}
          <button
            onClick={handleSkip}
            className="absolute top-4 right-4 text-muted-foreground hover:text-foreground transition-colors p-1 rounded-lg hover:bg-muted/50"
          >
            <X className="h-5 w-5" />
          </button>

          {/* Step content */}
          <div className="min-h-[280px] flex flex-col items-center text-center">
            <AnimatePresence mode="wait" custom={direction}>
              <motion.div
                key={currentStep}
                custom={direction}
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                className="flex flex-col items-center"
              >
                {/* Icon */}
                <div className={`relative mb-6`}>
                  <div className={`absolute inset-0 ${step.bgGlow} blur-2xl rounded-full scale-150`} />
                  <div className={`relative flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br ${step.color} shadow-lg`}>
                    <Icon className="h-10 w-10 text-white" />
                  </div>
                </div>

                {/* Title */}
                <h2 className="text-xl sm:text-2xl font-bold text-foreground mb-3 max-w-sm">
                  {step.title}
                </h2>

                {/* Description */}
                <p className="text-sm sm:text-base text-muted-foreground leading-relaxed max-w-sm">
                  {step.description}
                </p>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Step indicators */}
          <div className="flex items-center justify-center gap-2 mt-6 mb-6">
            {ONBOARDING_STEPS.map((_, idx) => (
              <button
                key={idx}
                onClick={() => {
                  setDirection(idx > currentStep ? 1 : -1)
                  setCurrentStep(idx)
                }}
                className="transition-all duration-300"
              >
                <motion.div
                  className="rounded-full"
                  animate={{
                    width: idx === currentStep ? 24 : 8,
                    height: 8,
                    backgroundColor:
                      idx === currentStep
                        ? 'oklch(0.527 0.15 155.71)'
                        : idx < currentStep
                          ? 'oklch(0.527 0.15 155.71 / 40%)'
                          : 'oklch(0.7 0.01 155 / 30%)',
                  }}
                  transition={{ duration: 0.3 }}
                />
              </button>
            ))}
          </div>

          {/* Navigation buttons */}
          <div className="flex items-center justify-between gap-3">
            <Button
              variant="ghost"
              onClick={goPrev}
              disabled={isFirst}
              className="gap-1 text-muted-foreground"
            >
              <ChevronLeft className="h-4 w-4" />
              Назад
            </Button>

            <div className="flex items-center gap-2">
              {!isLast && (
                <Button
                  variant="ghost"
                  onClick={handleSkip}
                  className="text-muted-foreground text-sm"
                >
                  Пропустить
                </Button>
              )}
              <Button
                onClick={goNext}
                className="gap-1 shadow-lg shadow-primary/20 font-semibold"
              >
                {isLast ? 'Начать использование' : 'Далее'}
                {!isLast && <ChevronRight className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  )
}
