'use client'

import React, { useEffect, useRef, useState, useCallback } from 'react'
import { useHydrated } from '@/hooks/use-hydrated'
import { formatCurrency } from '@/lib/finance/utils'

interface AnimatedCounterProps {
  /** The target number to animate to */
  value: number
  /** Duration in ms (default: 1500) */
  duration?: number
  /** Formatter function (default: formatCurrency) */
  formatter?: (value: number) => string
  /** Additional CSS classes */
  className?: string
}

export function AnimatedCounter({
  value,
  duration = 1500,
  formatter = formatCurrency,
  className,
}: AnimatedCounterProps) {
  const hydrated = useHydrated()
  // animatedValue is only used during the initial animation; after that we read the prop directly
  const [animatedValue, setAnimatedValue] = useState<number | null>(null)
  const [hasAnimated, setHasAnimated] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const rafRef = useRef<number>(0)

  const animate = useCallback(() => {
    const startTime = performance.now()
    const endValue = value

    const step = (currentTime: number) => {
      const elapsed = currentTime - startTime
      const progress = Math.min(elapsed / duration, 1)

      // Ease-out cubic: 1 - (1 - t)^3
      const eased = 1 - Math.pow(1 - progress, 3)
      const current = endValue * eased

      setAnimatedValue(Math.round(current))

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step)
      } else {
        setAnimatedValue(endValue)
        setHasAnimated(true)
      }
    }

    rafRef.current = requestAnimationFrame(step)
  }, [value, duration])

  useEffect(() => {
    if (!hydrated) return

    const element = ref.current
    if (!element) return

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && !hasAnimated) {
            animate()
          }
        })
      },
      { threshold: 0.1 }
    )

    observer.observe(element)

    return () => {
      observer.disconnect()
    }
  }, [hydrated, hasAnimated, animate])

  // Cleanup animation frame
  useEffect(() => {
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current)
      }
    }
  }, [])

  // Before hydration, show the formatted target value
  if (!hydrated) {
    return <span className={className}>{formatter(value)}</span>
  }

  // Once animation has completed, directly use the prop value (no more state updates needed)
  const displayNumber = hasAnimated ? value : (animatedValue ?? 0)

  return (
    <span ref={ref} className={className}>
      {formatter(displayNumber)}
    </span>
  )
}
