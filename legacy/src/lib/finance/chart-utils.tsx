'use client'

import React, { useState, useCallback } from 'react'
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
} from 'recharts'
import { AnimatePresence, motion } from 'framer-motion'
import { CategoryIcon } from '@/lib/finance/category-icon'

/* ------------------------------------------------------------------ */
/*  Shared Doughnut Chart Component                                     */
/*  - Responsive radius (CSS % based)                                   */
/*  - Push-out animation on hover (radial, away from center)            */
/*  - No dimming of other elements — only hovered one shifts out         */
/*  - Smooth spring-like transitions on segments                         */
/*  - Smooth animated center label (fade crossfade)                      */
/*  - Interactive legend below chart                                     */
/* ------------------------------------------------------------------ */

export interface DoughnutDataItem {
  categoryId: string
  categoryName: string
  amount: number
  percentage: number
  color: string
  icon?: string
}

interface DoughnutChartProps {
  data: DoughnutDataItem[]
  /** Label shown in the center when nothing is hovered */
  centerLabel: string
  /** Value shown in the center when nothing is hovered */
  centerValue: string
  /** Whether to show the interactive legend below */
  showLegend?: boolean
  /** Max number of legend items to show */
  maxLegendItems?: number
  /** Height class for the chart container, e.g. 'h-[220px]' */
  heightClass?: string
  /** Small/compact mode for inline use */
  compact?: boolean
  className?: string
}

/** Calculate the mid-angle for a pie slice (degrees) */
function getSliceMidAngle(data: DoughnutDataItem[], index: number): number {
  const total = data.reduce((s, d) => s + d.amount, 0)
  if (total === 0) return 0
  let cumAngle = 0
  for (let i = 0; i < index; i++) {
    cumAngle += (data[i].amount / total) * 360
  }
  const midAngle = cumAngle + (data[index].amount / total) * 180
  return midAngle
}

/** Convert degrees to radians, offset by -90 so 0° is top */
function degToRad(deg: number): number {
  return (deg - 90) * (Math.PI / 180)
}

/* ---- Center label animation variants ---- */
const centerVariants = {
  enter: { opacity: 0, y: 4, scale: 0.96 },
  center: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -4, scale: 0.96 },
}

export function DoughnutChart({
  data,
  centerLabel,
  centerValue,
  showLegend = true,
  maxLegendItems = 6,
  heightClass = 'h-[220px] sm:h-[260px]',
  compact = false,
  className = '',
}: DoughnutChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null)

  const handleMouseEnter = useCallback((_: unknown, index: number) => {
    if (data.length > 1) setActiveIndex(index)
  }, [data.length])

  const handleMouseLeave = useCallback(() => {
    setActiveIndex(null)
  }, [])

  const handleLegendEnter = useCallback((index: number) => {
    if (data.length > 1) setActiveIndex(index)
  }, [data.length])

  const handleLegendLeave = useCallback(() => {
    setActiveIndex(null)
  }, [])

  if (data.length === 0) return null

  const isSingleItem = data.length === 1
  const pushDistance = compact ? 8 : 12

  const activeItem = activeIndex !== null ? data[activeIndex] : null

  // Unique key for AnimatePresence — changes when hovered item changes
  const centerKey = activeIndex !== null ? `active-${activeIndex}` : 'default'

  return (
    <div className={className}>
      {/* Chart */}
      <div className={`${heightClass} w-full relative`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="amount"
              nameKey="categoryName"
              cx="50%"
              cy="50%"
              innerRadius="55%"
              outerRadius="80%"
              paddingAngle={2}
              strokeWidth={0}
              animationBegin={0}
              animationDuration={1000}
              animationEasing="ease-out"
              onMouseEnter={handleMouseEnter}
              onMouseLeave={handleMouseLeave}
            >
              {data.map((item, idx) => {
                const isActive = activeIndex === idx
                const midAngle = getSliceMidAngle(data, idx)
                const rad = degToRad(midAngle)
                // Push outward radially from center in the direction of the slice's midpoint
                const dx = isActive && !isSingleItem ? Math.cos(rad) * pushDistance : 0
                const dy = isActive && !isSingleItem ? Math.sin(rad) * pushDistance : 0

                return (
                  <Cell
                    key={idx}
                    fill={item.color}
                    style={{
                      transform: `translate(${dx}px, ${dy}px)`,
                      // No dimming — all segments stay fully visible
                      opacity: 1,
                      transition: isSingleItem
                        ? 'none'
                        : 'transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1)',
                      transformOrigin: 'center center',
                      outline: 'none',
                      cursor: isSingleItem ? 'default' : 'pointer',
                      // Subtle glow on the active segment only
                      filter: isActive && !isSingleItem
                        ? `drop-shadow(0 0 8px ${item.color}50)`
                        : 'none',
                    }}
                  />
                )
              })}
            </Pie>
          </PieChart>
        </ResponsiveContainer>

        {/* Center label overlay — smooth crossfade */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none overflow-hidden">
          <AnimatePresence mode="wait" initial={false}>
            {activeItem ? (
              <motion.div
                key={centerKey}
                variants={centerVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.25, ease: 'easeOut' }}
                className="flex flex-col items-center"
              >
                <span className={`${compact ? 'text-[10px]' : 'text-xs'} text-muted-foreground`}>
                  {activeItem.categoryName}
                </span>
                <span className={`${compact ? 'text-sm' : 'text-base'} font-bold text-foreground`}>
                  {activeItem.percentage}%
                </span>
                <span className={`${compact ? 'text-[9px]' : 'text-[10px]'} font-medium`} style={{ color: activeItem.color }}>
                  {activeItem.amount.toLocaleString('ru-RU')} ₽
                </span>
              </motion.div>
            ) : (
              <motion.div
                key={centerKey}
                variants={centerVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.25, ease: 'easeOut' }}
                className="flex flex-col items-center"
              >
                <span className={`${compact ? 'text-[10px]' : 'text-xs'} text-muted-foreground`}>
                  {centerLabel}
                </span>
                <span className={`${compact ? 'text-sm' : 'text-base'} font-bold text-foreground`}>
                  {centerValue}
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Interactive Legend */}
      {showLegend && (
        <div className={`mt-2 grid ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'} gap-x-3 gap-y-1 text-xs`}>
          {data.slice(0, maxLegendItems).map((cat, idx) => (
            <div
              key={cat.categoryId}
              className="flex items-center gap-1.5 rounded px-1 py-0.5 transition-colors cursor-default"
              style={{
                backgroundColor: activeIndex === idx ? `${cat.color}15` : 'transparent',
              }}
              onMouseEnter={() => handleLegendEnter(idx)}
              onMouseLeave={handleLegendLeave}
            >
              <span
                className="inline-flex size-4 shrink-0 items-center justify-center rounded transition-transform duration-200"
                style={{
                  color: cat.color,
                  transform: activeIndex === idx ? 'scale(1.15)' : 'scale(1)',
                }}
              >
                <CategoryIcon name={cat.icon || 'Tag'} className="size-3" />
              </span>
              <span
                className="truncate transition-colors duration-200"
                style={{
                  color: activeIndex === idx ? cat.color : undefined,
                }}
              >
                {cat.categoryName}
              </span>
              <span className="ml-auto font-medium tabular-nums text-foreground/70">
                {cat.percentage}%
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
