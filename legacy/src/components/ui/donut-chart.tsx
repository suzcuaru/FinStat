'use client'

import React, { useState, useMemo, useEffect, useRef } from 'react'
import { motion, AnimatePresence, cubicBezier } from 'framer-motion'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DonutSegment {
  id: string
  label: string
  value: number
  color: string
  percentage: number
}

export interface DonutChartProps {
  segments: DonutSegment[]
  /** Label shown in center when no segment is hovered */
  centerLabel?: string
  /** Value shown in center when no segment is hovered (formatted string) */
  centerValue?: string
  /** Size of the chart in px. Default 200 */
  size?: number
  /** Thickness of the ring. Default: auto-calculated based on size */
  ringThickness?: number
  /** Gap between segments in degrees. Default 2 */
  gapAngle?: number
  /** @deprecated No longer used — push-out animation removed */
  hoverPushOut?: number
  /** Called when a segment is hovered */
  onSegmentHover?: (index: number | null) => void
  /** External hover index (controlled mode) */
  activeIndex?: number | null
  /** Animation duration in ms for initial mount. Default 1000 */
  animationDuration?: number
  /** className for the container */
  className?: string
  /** Custom value formatter for center display */
  formatValueFn?: (value: number) => string
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Default formatter — Russian abbreviations */
function defaultFormatValue(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)} млн`
  }
  if (value >= 1_000) {
    return `${Math.round(value / 1_000)} тыс`
  }
  return value.toLocaleString('ru-RU')
}

/** Easing curve matching the spec: [0.25, 0.46, 0.45, 0.94] */
const CENTER_EASE = [0.25, 0.46, 0.45, 0.94] as const

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function DonutChart({
  segments,
  centerLabel = 'Всего',
  centerValue,
  size = 200,
  ringThickness: ringThicknessProp,
  gapAngle = 2,
  hoverPushOut: _hoverPushOut, // unused — push-out removed
  onSegmentHover: _onSegmentHover, // unused — hover on arcs removed; only external activeIndex from legend
  activeIndex: externalActiveIndex,
  animationDuration = 1000,
  className,
  formatValueFn = defaultFormatValue,
}: DonutChartProps) {
  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const [animProgress, setAnimProgress] = useState(0) // 0..1
  const rafRef = useRef<number>(0)
  const animCompleteRef = useRef(false)
  const prevDataKeyRef = useRef<string | null>(null)

  // Only external controlled mode — no internal hover on chart arcs
  const activeHoverIndex = externalActiveIndex ?? null

  // ---------------------------------------------------------------------------
  // Stable key derived from segment DATA (not reference) to detect real changes
  // ---------------------------------------------------------------------------
  const segmentsDataKey = useMemo(
    () => segments.map(s => `${s.id}:${s.percentage}:${s.value}`).join('|'),
    [segments]
  )

  // ---------------------------------------------------------------------------
  // Dimensions
  // ---------------------------------------------------------------------------
  const thickness = ringThicknessProp ?? Math.round(size * 0.18)
  const outerRadius = size / 2
  const innerRadius = outerRadius - thickness

  // ---------------------------------------------------------------------------
  // Compute conic-gradient stop positions for each segment
  // ---------------------------------------------------------------------------
  const segmentStops = useMemo(() => {
    if (segments.length === 0) return []

    const totalGapDeg = gapAngle * segments.length
    const availableDeg = 360 - totalGapDeg

    let cumulativeDeg = 0
    return segments.map((seg) => {
      const segDeg = (seg.percentage / 100) * availableDeg
      const startDeg = cumulativeDeg
      const endDeg = cumulativeDeg + segDeg
      cumulativeDeg = endDeg + gapAngle
      return { startDeg, endDeg }
    })
  }, [segments, gapAngle])

  // ---------------------------------------------------------------------------
  // Mount animation — plays once on mount, re-plays only when data changes
  // ---------------------------------------------------------------------------
  useEffect(() => {
    // If animation already completed and data hasn't changed, skip re-animation
    if (animCompleteRef.current && segmentsDataKey === prevDataKeyRef.current) {
      return
    }

    // Record the data key we're animating for
    prevDataKeyRef.current = segmentsDataKey
    animCompleteRef.current = false

    // All setState calls are inside rAF callbacks (asynchronous) to avoid
    // synchronous setState-in-effect lint violations and cascading renders.
    // Double-RAF ensures the browser paints the 0-state before animation begins.
    const resetRafId = requestAnimationFrame(() => {
      // Reset progress to 0 inside rAF (async, safe for lint)
      setAnimProgress(0)

      const secondRafId = requestAnimationFrame(() => {
        const startTime = performance.now()

        const animate = (now: number) => {
          const elapsed = now - startTime
          const raw = Math.min(elapsed / animationDuration, 1)
          // Ease: cubic-bezier(0.25, 0.46, 0.45, 0.94) approximation
          const eased = raw < 0.5
            ? 4 * raw * raw * raw
            : 1 - Math.pow(-2 * raw + 2, 3) / 2
          setAnimProgress(eased)
          if (raw < 1) {
            rafRef.current = requestAnimationFrame(animate)
          } else {
            animCompleteRef.current = true
          }
        }

        rafRef.current = requestAnimationFrame(animate)
      })

      // Store the second rAF id so cleanup can cancel it
      rafRef.current = secondRafId
    })

    return () => {
      cancelAnimationFrame(resetRafId)
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }
  }, [animationDuration, segmentsDataKey]) // segmentsDataKey is stable — only changes on real data changes

  // ---------------------------------------------------------------------------
  // Build conic-gradient string for each segment layer
  // ---------------------------------------------------------------------------
  const gradientLayers = useMemo(() => {
    if (segments.length === 0) return []

    const n = segments.length

    return segments.map((seg, i) => {
      const stop = segmentStops[i]
      const animatedEndDeg = stop.startDeg + (stop.endDeg - stop.startDeg) * animProgress

      // Conic-gradient: color from startDeg to animatedEndDeg, transparent elsewhere
      const gradient = `conic-gradient(
        from ${stop.startDeg}deg,
        ${seg.color} 0deg,
        ${seg.color} ${animatedEndDeg - stop.startDeg}deg,
        transparent ${animatedEndDeg - stop.startDeg}deg,
        transparent 360deg
      )`

      // z-index: cyclic overlap
      // segment[0] = N, segment[1] = N-1, ..., segment[n-1] = 1
      // BUT segment[n-1] gets +N+1 so it wraps around above segment[0]
      // This creates: Red > Green, Green > Blue, Blue > Red ✓
      let zIndex = n - i
      if (i === n - 1) zIndex = n + 1

      return {
        id: seg.id,
        gradient,
        zIndex,
        color: seg.color,
        index: i,
      }
    })
  }, [segments, segmentStops, animProgress])

  // ---------------------------------------------------------------------------
  // Derived values for center display
  // ---------------------------------------------------------------------------
  const totalValue = useMemo(() => segments.reduce((sum, s) => sum + s.value, 0), [segments])
  const displayCenterValue = centerValue ?? formatValueFn(totalValue)

  const hoveredSegment = activeHoverIndex !== null && activeHoverIndex >= 0 && activeHoverIndex < segments.length
    ? segments[activeHoverIndex]
    : null

  // Center text sizing (responsive to chart size)
  const labelFontSize = Math.max(size * 0.058, 10)
  const valueFontSize = Math.max(size * 0.11, 14)
  const pctFontSize = Math.max(size * 0.058, 10)

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  if (segments.length === 0) {
    return (
      <div
        className={className}
        style={{ width: size, height: size, position: 'relative' }}
      >
        <div
          style={{
            width: size,
            height: size,
            borderRadius: '50%',
            background: 'var(--muted)',
            opacity: 0.08,
          }}
        />
      </div>
    )
  }

  // Radial mask to create the donut hole
  const maskImage = `radial-gradient(circle at center, transparent ${innerRadius}px, black ${innerRadius}px, black ${outerRadius}px, transparent ${outerRadius}px)`

  return (
    <div
      className={className}
      style={{
        width: size,
        height: size,
        position: 'relative',
        userSelect: 'none',
      }}
    >
      {/* Background track ring */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: '50%',
          background: 'var(--muted)',
          opacity: 0.06,
          WebkitMaskImage: maskImage,
          maskImage,
        }}
      />

      {/* Segment layers — highlight from external activeIndex (legend hover) only */}
      {gradientLayers.map((layer) => {
        const isActive = activeHoverIndex === layer.index
        const isDimmed = activeHoverIndex !== null && !isActive

        return (
          <div
            key={layer.id}
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: '50%',
              background: layer.gradient,
              WebkitMaskImage: maskImage,
              maskImage,
              zIndex: isActive ? gradientLayers.length + 2 : layer.zIndex,
              opacity: isDimmed ? 0.35 : 1,
              filter: isActive ? `drop-shadow(0 0 10px ${layer.color}66)` : 'none',
              transition: 'opacity 0.25s ease, filter 0.25s ease',
            }}
          />
        )
      })}

      {/* Center Text */}
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          textAlign: 'center',
          pointerEvents: 'none',
          maxWidth: innerRadius * 1.4,
          overflow: 'hidden',
        }}
      >
        <AnimatePresence mode="wait">
          {hoveredSegment ? (
            <motion.div
              key={`hovered-${hoveredSegment.id}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: cubicBezier(...CENTER_EASE) }}
            >
              <div
                className="text-muted-foreground"
                style={{
                  fontSize: labelFontSize,
                  fontWeight: 500,
                  lineHeight: 1.3,
                  letterSpacing: '0.02em',
                  marginBottom: 2,
                }}
              >
                {hoveredSegment.label}
              </div>
              <div
                style={{
                  fontSize: valueFontSize,
                  fontWeight: 700,
                  color: hoveredSegment.color,
                  lineHeight: 1.2,
                  letterSpacing: '-0.02em',
                }}
              >
                {formatValueFn(hoveredSegment.value)}
              </div>
              <div
                className="text-muted-foreground"
                style={{
                  fontSize: pctFontSize,
                  fontWeight: 600,
                  lineHeight: 1.4,
                  opacity: 0.7,
                }}
              >
                {hoveredSegment.percentage.toFixed(1)}%
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="center-default"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: cubicBezier(...CENTER_EASE) }}
            >
              <div
                className="text-muted-foreground"
                style={{
                  fontSize: labelFontSize,
                  fontWeight: 500,
                  lineHeight: 1.3,
                  letterSpacing: '0.02em',
                  marginBottom: 2,
                }}
              >
                {centerLabel}
              </div>
              <div
                className="text-foreground"
                style={{
                  fontSize: valueFontSize,
                  fontWeight: 700,
                  lineHeight: 1.2,
                  letterSpacing: '-0.02em',
                }}
              >
                {displayCenterValue}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
