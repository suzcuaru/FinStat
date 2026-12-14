import React, { useRef, useCallback, useEffect } from 'react'
import { cn } from '@/lib/utils'

interface OverlayScrollContainerProps {
  children: React.ReactNode
  className?: string
  contentClassName?: string
}

/**
 * Контейнер с наложенным (overlay) скроллбаром: ползунок не занимает место в вёрстке.
 *
 * Важно: во время скролла НЕ происходит ни одного setState — ни ползунок, ни видимость
 * скроллбара обновляются императивно через ref. Раньше `setState` в `onScroll` заставлял React
 * перерендеривать всю вкладку (карточки, графики, framer-motion) на каждом кадре; особенно
 * сильно это проявлялось при прокрутке тачпадом, где события идут непрерывным потоком,
 * а не дискретными шагами, как у колеса мыши.
 *
 * `overscroll-behavior: contain` не даёт импульсу тачпада «прократить» родительские слои
 * и сдвинуть всю оболочку окна на краях прокрутки.
 */
export function OverlayScrollContainer({
  children,
  className,
  contentClassName,
}: OverlayScrollContainerProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const draggingRef = useRef(false)
  const lastScrollRef = useRef(0)

  /** Пересчитать ползунок напрямую в DOM — без setState и без перерендера React. */
  const updateThumb = useCallback(() => {
    const el = viewportRef.current
    const thumb = thumbRef.current
    if (!el || !thumb) return
    const { scrollTop, scrollHeight, clientHeight } = el
    if (scrollHeight <= clientHeight + 2) {
      thumb.style.height = '0px'
      thumb.style.opacity = '0'
      return
    }
    const thumbHeight = Math.max(24, (clientHeight / scrollHeight) * clientHeight)
    const maxScroll = scrollHeight - clientHeight
    const top = maxScroll > 0 ? (scrollTop / maxScroll) * (clientHeight - thumbHeight) : 0
    thumb.style.height = `${thumbHeight}px`
    // translate3d — композиторский слой: прокрутка не вызывает reflow.
    thumb.style.transform = `translate3d(0, ${top}px, 0)`
    thumb.style.opacity = '1'
  }, [])

  /** Видимость скроллбара тоже меняется только стилем — React не перерендеривается. */
  const setBarVisible = useCallback((value: boolean) => {
    if (barRef.current) barRef.current.style.opacity = value ? '1' : '0'
  }, [])

  const showScrollbar = useCallback(() => {
    setBarVisible(true)
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    hideTimerRef.current = setTimeout(() => {
      if (!draggingRef.current) setBarVisible(false)
    }, 1200)
  }, [setBarVisible])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return

    const onScroll = () => {
      updateThumb()
      // Ползунок показываем только при реальном движении (не при программной прокрутке).
      if (Math.abs(el.scrollTop - lastScrollRef.current) > 1) showScrollbar()
      lastScrollRef.current = el.scrollTop
    }

    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [updateThumb, showScrollbar])

  // Размер контента меняется — пересчитать ползунок (опять же без setState).
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const ro = new ResizeObserver(() => updateThumb())
    ro.observe(el)
    const child = el.firstElementChild
    if (child) ro.observe(child)
    updateThumb()
    return () => ro.disconnect()
  }, [updateThumb])

  useEffect(
    () => () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    },
    []
  )

  // Перетаскивание ползунка
  const handleThumbMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      draggingRef.current = true
      setBarVisible(true)

      const startY = e.clientY
      const el = viewportRef.current
      if (!el) return
      const startScrollTop = el.scrollTop
      const thumbRatio = el.clientHeight / el.scrollHeight

      const onMouseMove = (moveEvent: MouseEvent) => {
        const deltaY = moveEvent.clientY - startY
        el.scrollTop = startScrollTop + deltaY / thumbRatio
        updateThumb()
      }

      const onMouseUp = () => {
        draggingRef.current = false
        hideTimerRef.current = setTimeout(() => setBarVisible(false), 800)
        document.removeEventListener('mousemove', onMouseMove)
        document.removeEventListener('mouseup', onMouseUp)
      }

      document.addEventListener('mousemove', onMouseMove)
      document.addEventListener('mouseup', onMouseUp)
    },
    [setBarVisible, updateThumb]
  )

  // Клик по дорожке — прыжок к позиции
  const handleTrackClick = useCallback(
    (e: React.MouseEvent) => {
      const el = viewportRef.current
      if (!el || el.scrollHeight <= el.clientHeight + 2) return
      const rect = e.currentTarget.getBoundingClientRect()
      const ratio = (e.clientY - rect.top) / rect.height
      el.scrollTop = ratio * (el.scrollHeight - el.clientHeight)
      updateThumb()
      showScrollbar()
    },
    [updateThumb, showScrollbar]
  )

  return (
    <div
      className={cn('relative', className)}
      onMouseEnter={() => {
        setBarVisible(true)
        updateThumb()
      }}
      onMouseLeave={() => {
        if (!draggingRef.current) setBarVisible(false)
      }}
    >
      {/* Прокручиваемая область со скрытым нативным скроллбаром */}
      <div
        ref={viewportRef}
        className={cn(
          'h-full w-full overflow-y-scroll overflow-x-hidden overscroll-contain',
          contentClassName
        )}
        style={{ scrollbarWidth: 'none' }}
      >
        {children}
      </div>

      {/* Наложенный скроллбар (всегда в DOM, управляется стилями) */}
      <div
        ref={barRef}
        className="pointer-events-none absolute right-0 top-0 bottom-0 z-10 w-3 opacity-0 transition-opacity duration-300"
      >
        <div
          className="pointer-events-auto absolute right-1 top-1 bottom-1 w-1.5 cursor-pointer rounded-full"
          onClick={handleTrackClick}
        />
        <div
          ref={thumbRef}
          className={cn(
            'pointer-events-auto absolute right-0.5 top-0 w-1.5 cursor-pointer rounded-full',
            'bg-foreground/15 hover:bg-foreground/25 active:bg-foreground/35',
            'dark:bg-foreground/12 dark:hover:bg-foreground/20 dark:active:bg-foreground/30',
            // Только цвет: переход height/top создавал layout-работу на каждом кадре скролла.
            'transition-colors duration-150'
          )}
          style={{ height: 0, transform: 'translate3d(0, 0, 0)', opacity: 0 }}
          onMouseDown={handleThumbMouseDown}
        />
      </div>
    </div>
  )
}
