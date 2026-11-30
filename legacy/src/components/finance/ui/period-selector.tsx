'use client'

import React, { useState, useMemo } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  addMonths,
  subMonths,
  isSameMonth,
  isSameDay,
  isWithinInterval,
  startOfYear,
  endOfYear,
} from 'date-fns'
import { ru } from 'date-fns/locale'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

/* ------------------------------------------------------------------ */
/*  Types                                                               */
/* ------------------------------------------------------------------ */
export type PeriodValue = Date | { from: Date; to: Date } | null

export interface PeriodSelectorProps {
  mode: 'single' | 'range'
  value: PeriodValue
  onChange: (value: PeriodValue) => void
  presets?: boolean
  className?: string
}

/* ------------------------------------------------------------------ */
/*  Russian weekday headers (Monday start)                              */
/* ------------------------------------------------------------------ */
const WEEKDAYS_RU = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

/* ------------------------------------------------------------------ */
/*  Month names for the dropdown                                        */
/* ------------------------------------------------------------------ */
const MONTH_NAMES_RU = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
]

/* ------------------------------------------------------------------ */
/*  Preset definitions                                                  */
/* ------------------------------------------------------------------ */
interface PresetDef {
  label: string
  getRange: () => { from: Date; to: Date }
}

const PRESETS: PresetDef[] = [
  {
    label: 'Сегодня',
    getRange: () => {
      const today = new Date()
      return { from: today, to: today }
    },
  },
  {
    label: 'Эта неделя',
    getRange: () => {
      const now = new Date()
      const start = startOfWeek(now, { weekStartsOn: 1 })
      const end = endOfWeek(now, { weekStartsOn: 1 })
      return { from: start, to: end }
    },
  },
  {
    label: 'Этот месяц',
    getRange: () => {
      const now = new Date()
      return { from: startOfMonth(now), to: endOfMonth(now) }
    },
  },
  {
    label: 'Прошлый месяц',
    getRange: () => {
      const now = new Date()
      const prevMonth = subMonths(now, 1)
      return { from: startOfMonth(prevMonth), to: endOfMonth(prevMonth) }
    },
  },
  {
    label: 'Этот год',
    getRange: () => {
      const now = new Date()
      return { from: startOfYear(now), to: endOfYear(now) }
    },
  },
]

/* ------------------------------------------------------------------ */
/*  Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Generate all days to display in a month grid (6 weeks x 7 days) */
function getMonthGrid(baseDate: Date): Date[] {
  const monthStart = startOfMonth(baseDate)
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 })
  // Always show 6 rows (42 cells)
  const days: Date[] = []
  for (let i = 0; i < 42; i++) {
    days.push(addDays(gridStart, i))
  }
  return days
}

/** Check if a preset is currently active */
function isPresetActive(preset: PresetDef, value: PeriodValue, mode: string): boolean {
  if (mode === 'single' || !value) return false
  const range = value as { from: Date; to: Date }
  const presetRange = preset.getRange()
  return (
    isSameDay(range.from, presetRange.from) &&
    isSameDay(range.to, presetRange.to)
  )
}

/* ------------------------------------------------------------------ */
/*  Single Month Calendar Grid                                          */
/* ------------------------------------------------------------------ */
function MonthGrid({
  baseDate,
  mode,
  value,
  onDayClick,
  hoveringDate,
  onHover,
}: {
  baseDate: Date
  mode: 'single' | 'range'
  value: PeriodValue
  onDayClick: (date: Date) => void
  hoveringDate: Date | null
  onHover: (date: Date | null) => void
}) {
  const today = new Date()
  const days = useMemo(() => getMonthGrid(baseDate), [baseDate])

  // Parse value for comparisons
  const singleDate = mode === 'single' && value instanceof Date ? value : null
  const rangeFrom = mode === 'range' && value && typeof value === 'object' && 'from' in value ? (value as { from: Date; to: Date }).from : null
  const rangeTo = mode === 'range' && value && typeof value === 'object' && 'to' in value ? (value as { from: Date; to: Date }).to : null

  // Determine if we're in "selecting" state (range from selected but no to yet)
  const isSelectingRange = mode === 'range' && rangeFrom && !rangeTo

  return (
    <div className="select-none">
      {/* Weekday headers */}
      <div className="grid grid-cols-7 mb-1">
        {WEEKDAYS_RU.map((day) => (
          <div
            key={day}
            className="flex items-center justify-center h-8 text-xs font-medium text-muted-foreground"
          >
            {day}
          </div>
        ))}
      </div>

      {/* Day grid */}
      <div className="grid grid-cols-7">
        {days.map((day, idx) => {
          const inCurrentMonth = isSameMonth(day, baseDate)
          const isToday = isSameDay(day, today)
          const isSingleSelected = singleDate ? isSameDay(day, singleDate) : false
          const isRangeStart = rangeFrom ? isSameDay(day, rangeFrom) : false
          const isRangeEnd = rangeTo ? isSameDay(day, rangeTo) : false

          // Determine if day is in the range (including hover preview)
          let isInRange = false
          if (mode === 'range' && rangeFrom) {
            if (rangeTo) {
              // Completed range
              isInRange = isWithinInterval(day, { start: rangeFrom, end: rangeTo })
            } else if (hoveringDate) {
              // Preview range while hovering
              const previewStart = rangeFrom < hoveringDate ? rangeFrom : hoveringDate
              const previewEnd = rangeFrom < hoveringDate ? hoveringDate : rangeFrom
              isInRange = isWithinInterval(day, { start: previewStart, end: previewEnd })
            }
          }

          const isHighlight = isSingleSelected || isRangeStart || isRangeEnd

          return (
            <button
              key={idx}
              type="button"
              disabled={!inCurrentMonth}
              onClick={() => inCurrentMonth && onDayClick(day)}
              onMouseEnter={() => inCurrentMonth && onHover(day)}
              onMouseLeave={() => onHover(null)}
              className={cn(
                'relative flex items-center justify-center h-8 w-full text-sm rounded-md transition-all duration-150',
                !inCurrentMonth && 'text-muted-foreground/30 cursor-default',
                inCurrentMonth && 'cursor-pointer hover:bg-muted/60',
                isToday && !isHighlight && 'font-bold text-primary',
                isHighlight && 'bg-primary text-primary-foreground hover:bg-primary/90 font-semibold',
                isInRange && !isHighlight && 'bg-primary/10',
                // Range bar visualization
                isRangeStart && 'rounded-l-md',
                isRangeEnd && 'rounded-r-md',
              )}
            >
              {format(day, 'd')}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Month Selector                                                      */
/* ------------------------------------------------------------------ */
function MonthSelector({
  selectedMonthIndex,
  onSelect,
  onBack,
}: {
  selectedMonthIndex: number
  onSelect: (monthIndex: number) => void
  onBack: () => void
}) {
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors mb-2"
      >
        <ChevronLeft className="size-3.5" />
        Назад
      </button>
      <div className="grid grid-cols-3 gap-1.5">
        {MONTH_NAMES_RU.map((name, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => onSelect(idx)}
            className={cn(
              'rounded-md px-2 py-1.5 text-xs font-medium transition-all duration-150',
              idx === selectedMonthIndex
                ? 'bg-primary text-primary-foreground'
                : 'hover:bg-muted/60 text-foreground/80',
            )}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Main PeriodSelector Component                                       */
/* ------------------------------------------------------------------ */
export function PeriodSelector({
  mode,
  value,
  onChange,
  presets = true,
  className,
}: PeriodSelectorProps) {
  const today = new Date()

  // Current viewing month for left calendar
  const [viewDate, setViewDate] = useState<Date>(startOfMonth(today))
  // For range mode, second month
  const [viewDate2, setViewDate2] = useState<Date>(addMonths(startOfMonth(today), 1))

  // Month selector state
  const [showMonthSelector, setShowMonthSelector] = useState(false)
  const [monthSelectorTarget, setMonthSelectorTarget] = useState<1 | 2>(1)

  // Hovering date for range preview
  const [hoveringDate, setHoveringDate] = useState<Date | null>(null)

  // Range selection state: track if we've selected "from" and are now selecting "to"
  const [rangeSelectingTo, setRangeSelectingTo] = useState(false)

  const navigatePrev = () => {
    setViewDate((prev) => subMonths(prev, 1))
    setViewDate2((prev) => subMonths(prev, 1))
  }

  const navigateNext = () => {
    setViewDate((prev) => addMonths(prev, 1))
    setViewDate2((prev) => addMonths(prev, 1))
  }

  const handleMonthClick = (target: 1 | 2) => {
    setMonthSelectorTarget(target)
    setShowMonthSelector(true)
  }

  const handleMonthSelect = (monthIndex: number) => {
    if (monthSelectorTarget === 1) {
      const newDate = new Date(viewDate.getFullYear(), monthIndex, 1)
      setViewDate(newDate)
      setViewDate2(addMonths(newDate, 1))
    } else {
      const newDate = new Date(viewDate2.getFullYear(), monthIndex, 1)
      setViewDate2(newDate)
      setViewDate(subMonths(newDate, 1))
    }
    setShowMonthSelector(false)
  }

  const handleDayClick = (date: Date) => {
    if (mode === 'single') {
      onChange(date)
    } else {
      // Range mode
      if (!rangeSelectingTo) {
        // First click = set "from" date
        onChange({ from: date, to: date })
        setRangeSelectingTo(true)
      } else {
        // Second click = set "to" date
        const currentFrom = value && typeof value === 'object' && 'from' in value ? (value as { from: Date; to: Date }).from : date
        if (date < currentFrom) {
          onChange({ from: date, to: currentFrom })
        } else {
          onChange({ from: currentFrom, to: date })
        }
        setRangeSelectingTo(false)
      }
    }
  }

  const handlePresetClick = (preset: PresetDef) => {
    const range = preset.getRange()
    onChange(range)
    setRangeSelectingTo(false)
    // Navigate to show the "from" month
    setViewDate(startOfMonth(range.from))
    if (mode === 'range') {
      setViewDate2(startOfMonth(range.to))
    }
  }

  // Format month/year for header
  const monthLabel1 = format(viewDate, 'LLLL yyyy', { locale: ru })
  const monthLabel2 = format(viewDate2, 'LLLL yyyy', { locale: ru })

  return (
    <div className={cn('bg-popover text-popover-foreground rounded-lg border shadow-md p-3', className)}>
      {/* Presets */}
      {presets && (
        <div className="flex flex-wrap gap-1.5 mb-3">
          {PRESETS.map((preset) => (
            <Button
              key={preset.label}
              variant={isPresetActive(preset, value, mode) ? 'default' : 'outline'}
              size="sm"
              className="h-7 text-xs px-2.5"
              onClick={() => handlePresetClick(preset)}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      )}

      {/* Calendar grid(s) */}
      <div className={cn('flex gap-4', mode === 'range' ? 'flex-col md:flex-row' : '')}>
        {/* Month 1 */}
        <div className="flex-1 min-w-[240px]">
          {/* Header */}
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={navigatePrev}
              className="flex size-7 items-center justify-center rounded-md hover:bg-muted/60 transition-colors"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => handleMonthClick(1)}
              className="text-sm font-semibold capitalize hover:text-primary transition-colors px-2 py-1 rounded-md hover:bg-muted/40"
            >
              {monthLabel1}
            </button>
            <div className="size-7" /> {/* spacer */}
          </div>

          {/* Month selector or grid */}
          {showMonthSelector && monthSelectorTarget === 1 ? (
            <MonthSelector
              selectedMonthIndex={viewDate.getMonth()}
              onSelect={handleMonthSelect}
              onBack={() => setShowMonthSelector(false)}
            />
          ) : (
            <MonthGrid
              baseDate={viewDate}
              mode={mode}
              value={value}
              onDayClick={handleDayClick}
              hoveringDate={hoveringDate}
              onHover={setHoveringDate}
            />
          )}
        </div>

        {/* Month 2 (range mode only) */}
        {mode === 'range' && (
          <div className="flex-1 min-w-[240px]">
            {/* Header */}
            <div className="flex items-center justify-between mb-2">
              <div className="size-7" /> {/* spacer */}
              <button
                type="button"
                onClick={() => handleMonthClick(2)}
                className="text-sm font-semibold capitalize hover:text-primary transition-colors px-2 py-1 rounded-md hover:bg-muted/40"
              >
                {monthLabel2}
              </button>
              <button
                type="button"
                onClick={navigateNext}
                className="flex size-7 items-center justify-center rounded-md hover:bg-muted/60 transition-colors"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>

            {/* Month selector or grid */}
            {showMonthSelector && monthSelectorTarget === 2 ? (
              <MonthSelector
                selectedMonthIndex={viewDate2.getMonth()}
                onSelect={handleMonthSelect}
                onBack={() => setShowMonthSelector(false)}
              />
            ) : (
              <MonthGrid
                baseDate={viewDate2}
                mode={mode}
                value={value}
                onDayClick={handleDayClick}
                hoveringDate={hoveringDate}
                onHover={setHoveringDate}
              />
            )}
          </div>
        )}
      </div>

      {/* Range selection hint */}
      {mode === 'range' && (
        <div className="mt-3 pt-2 border-t border-border/50 text-xs text-muted-foreground text-center">
          {rangeSelectingTo
            ? 'Выберите конечную дату'
            : value && typeof value === 'object' && 'from' in value && 'to' in value
              ? `${format((value as { from: Date; to: Date }).from, 'd MMM', { locale: ru })} — ${format((value as { from: Date; to: Date }).to, 'd MMM yyyy', { locale: ru })}`
              : 'Выберите начальную дату'}
        </div>
      )}
    </div>
  )
}
