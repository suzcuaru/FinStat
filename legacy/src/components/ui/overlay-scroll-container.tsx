'use client'

import React, { useRef, useState, useCallback, useEffect } from 'react'
import { cn } from '@/lib/utils'

interface OverlayScrollContainerProps {
  children: React.ReactNode
  className?: string
  contentClassName?: string
}

/**
 * A scroll container with a custom overlay scrollbar that floats on top of content.
 * The scrollbar takes ZERO layout space — it's absolutely positioned on the right edge.
 * It only appears when hovering over the scroll area or actively scrolling.
 */
export function OverlayScrollContainer({
  children,
  className,
  contentClassName,
}: OverlayScrollContainerProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)
  const [scrollState, setScrollState] = useState({ scrollTop: 0, scrollHeight: 0, clientHeight: 0 })
  const [isVisible, setIsVisible] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const lastScrollRef = useRef(0)

  // Track scroll position
  const updateScrollState = useCallback(() => {
    const el = viewportRef.current
    if (!el) return
    setScrollState({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    })
  }, [])

  // Show scrollbar temporarily
  const showScrollbar = useCallback(() => {
    setIsVisible(true)
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    hideTimerRef.current = setTimeout(() => {
      if (!isDragging) setIsVisible(false)
    }, 1200)
  }, [isDragging])

  // Handle scroll events
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return

    const onScroll = () => {
      updateScrollState()
      const now = Date.now()
      // Only show on actual scroll movement (not programmatic)
      if (Math.abs(el.scrollTop - lastScrollRef.current) > 1) {
        showScrollbar()
      }
      lastScrollRef.current = el.scrollTop
    }

    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [updateScrollState, showScrollbar])

  // Observe content size changes
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return

    const ro = new ResizeObserver(() => updateScrollState())
    ro.observe(el)

    // Also observe first child for content changes
    const child = el.firstElementChild
    if (child) {
      const childRo = new ResizeObserver(() => updateScrollState())
      childRo.observe(child)
      return () => { ro.disconnect(); childRo.disconnect() }
    }

    return () => ro.disconnect()
  }, [updateScrollState])

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    }
  }, [])

  // Drag handling for thumb
  const handleThumbMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
    setIsVisible(true)

    const startY = e.clientY
    const el = viewportRef.current
    if (!el) return
    const startScrollTop = el.scrollTop
    const trackHeight = el.clientHeight
    const contentHeight = el.scrollHeight
    const thumbRatio = trackHeight / contentHeight

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaY = moveEvent.clientY - startY
      el.scrollTop = startScrollTop + deltaY / thumbRatio
      updateScrollState()
    }

    const onMouseUp = () => {
      setIsDragging(false)
      // Auto-hide after release
      hideTimerRef.current = setTimeout(() => setIsVisible(false), 800)
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }, [updateScrollState])

  // Calculate thumb dimensions
  const canScroll = scrollState.scrollHeight > scrollState.clientHeight + 2
  const thumbHeight = canScroll
    ? Math.max(24, (scrollState.clientHeight / scrollState.scrollHeight) * scrollState.clientHeight)
    : 0
  const trackScrollable = scrollState.clientHeight - thumbHeight
  const thumbTop = scrollState.clientHeight > 0 && scrollState.scrollHeight > scrollState.clientHeight
    ? (scrollState.scrollTop / (scrollState.scrollHeight - scrollState.clientHeight)) * trackScrollable
    : 0

  // Handle track click (jump to position)
  const handleTrackClick = useCallback((e: React.MouseEvent) => {
    const el = viewportRef.current
    if (!el || !canScroll) return
    const rect = e.currentTarget.getBoundingClientRect()
    const clickY = e.clientY - rect.top
    const ratio = clickY / rect.height
    el.scrollTop = ratio * (scrollState.scrollHeight - scrollState.clientHeight)
    updateScrollState()
    showScrollbar()
  }, [canScroll, updateScrollState, showScrollbar, scrollState])

  return (
    <div
      className={cn('relative', className)}
      onMouseEnter={() => { setIsVisible(true); updateScrollState() }}
      onMouseLeave={() => { if (!isDragging) setIsVisible(false) }}
    >
      {/* Scrollable viewport with hidden native scrollbar */}
      <div
        ref={viewportRef}
        className={cn('h-full w-full overflow-y-scroll overflow-x-hidden', contentClassName)}
        style={{ scrollbarWidth: 'none' }}
      >
        {children}
      </div>

      {/* Custom overlay scrollbar */}
      {canScroll && (
        <div
          className={cn(
            'absolute right-0 top-0 bottom-0 w-3 z-10 pointer-events-none transition-opacity duration-300',
            isVisible || isDragging ? 'opacity-100' : 'opacity-0'
          )}
        >
          {/* Track (clickable) */}
          <div
            className="absolute right-1 top-1 bottom-1 w-1.5 rounded-full pointer-events-auto cursor-pointer"
            onClick={handleTrackClick}
          />

          {/* Thumb (draggable) */}
          <div
            ref={thumbRef}
            className={cn(
              'absolute right-0.5 w-1.5 rounded-full pointer-events-auto cursor-pointer',
              'bg-foreground/15 hover:bg-foreground/25 active:bg-foreground/35',
              'dark:bg-foreground/12 dark:hover:bg-foreground/20 dark:active:bg-foreground/30',
              'transition-[background-color,height,top] duration-150'
            )}
            style={{
              top: thumbTop,
              height: thumbHeight,
            }}
            onMouseDown={handleThumbMouseDown}
          />
        </div>
      )}
    </div>
  )
}
