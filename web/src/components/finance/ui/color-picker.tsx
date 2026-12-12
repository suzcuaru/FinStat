import { useRef } from 'react'
import { cn } from '@/lib/utils'

/**
 * Палитра готовых цветов и кружок «свой цвет» (R5-3b, пожелание владельца 12.12.2026).
 *
 * Готовые цвета — кнопками; последний кружок открывает системный выбор цвета
 * (`input type="color"`): выбранный цвет показывается тем же кружком с галочкой,
 * даже если его нет в палитре. Значение — любой HEX (`#rrggbb`).
 */
interface ColorPickerProps {
  /** Готовые цвета палитры */
  colors: string[]
  /** Текущий выбранный цвет */
  value: string
  onChange: (color: string) => void
  className?: string
}

function Check() {
  return (
    <svg className="size-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  )
}

export function ColorPicker({ colors, value, onChange, className }: ColorPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  // Свой цвет: значение не входит в готовую палитру
  const custom = !colors.includes(value)

  return (
    <div className={cn('flex flex-wrap items-center gap-2.5', className)}>
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          title={color}
          aria-label={`Выбрать цвет ${color}`}
          onClick={() => onChange(color)}
          className={cn(
            'flex size-8 items-center justify-center rounded-full transition-all',
            value === color ? 'ring-2 ring-offset-2 ring-offset-background scale-110' : 'hover:scale-105',
          )}
          style={{
            backgroundColor: color,
            ...(value === color ? { boxShadow: `0 0 0 2px var(--background), 0 0 0 4px ${color}` } : {}),
          }}
        >
          {value === color && <Check />}
        </button>
      ))}

      {/* Свой цвет: кружок с системным выбором; если он выбран — показывает его цвет */}
      <button
        type="button"
        title="Свой цвет"
        aria-label="Выбрать свой цвет"
        onClick={() => inputRef.current?.click()}
        className={cn(
          'relative flex size-8 items-center justify-center overflow-hidden rounded-full border transition-all',
          custom
            ? 'ring-2 ring-offset-2 ring-offset-background scale-110 border-transparent'
            : 'border-border/60 bg-muted hover:scale-105',
        )}
        style={custom ? { backgroundColor: value, boxShadow: `0 0 0 2px var(--background), 0 0 0 4px ${value}` } : undefined}
      >
        {custom ? <Check /> : <span className="text-base leading-none text-muted-foreground">+</span>}
      </button>

      {/* Системный выбор цвета: сам input скрыт, открывается щелчком по кружку */}
      <input
        ref={inputRef}
        type="color"
        value={custom ? value : (colors[0] ?? '#10b981')}
        onChange={(event) => onChange(event.target.value)}
        className="sr-only"
        aria-hidden
        tabIndex={-1}
      />
    </div>
  )
}
