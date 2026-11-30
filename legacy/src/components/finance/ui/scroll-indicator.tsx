'use client'

import React, { useRef, useState, useEffect, useCallback } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { cn } from '@/lib/utils'

interface ScrollIndicatorProps {
  children: React.ReactNode
  className?: string
  /** Height of the scrollable area, defaults to auto */
  maxHeight?: string
}

export function ScrollIndicator({ children, className, maxHeight = '400px' }: ScrollIndicatorProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [canScrollDown, setCanScrollDown] = useState(false)
  const [canScrollUp, setCanScrollUp] = useState(false)

  const checkScroll = useCallback(() => {
    const el = containerRef.current
    if (!el) return
    const threshold = 10
    setCanScrollDown(el.scrollTop + el.clientHeight < el.scrollHeight - threshold)
    setCanScrollUp(el.scrollTop > threshold)
  }, [])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    checkScroll()

    // Observe size changes
    const observer = new ResizeObserver(checkScroll)
    observer.observe(el)

    return () => observer.disconnect()
  }, [checkScroll])

  // Re-check when children change
  useEffect(() => {
    checkScroll()
  }, [children, checkScroll])

  return (
    <div className={cn('relative', className)}>
      {/* Top arrow indicator */}
      <div
        className={cn(
          'absolute top-0 left-1/2 -translate-x-1/2 z-10 flex items-start justify-center pt-1 pointer-events-none transition-opacity duration-300',
          canScrollUp ? 'opacity-40' : 'opacity-0'
        )}
      >
        <ChevronUp className="size-4 text-muted-foreground" />
      </div>

      {/* Scrollable content */}
      <div
        ref={containerRef}
        onScroll={checkScroll}
        className="overflow-y-auto"
        style={{ maxHeight }}
      >
        {children}
      </div>

      {/* Bottom arrow indicator */}
      <div
        className={cn(
          'absolute bottom-0 left-1/2 -translate-x-1/2 z-10 flex items-end justify-center pb-1 pointer-events-none transition-opacity duration-300',
          canScrollDown ? 'opacity-40' : 'opacity-0'
        )}
      >
        <ChevronDown className="size-4 text-muted-foreground" />
      </div>
    </div>
  )
}
