import React, { useLayoutEffect, useMemo, useState } from 'react'
import { Wallet, Minus, Square, Copy, X } from 'lucide-react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isDesktop } from '@/lib/finance/api'
import { cn } from '@/lib/utils'

/**
 * Своя панель заголовка окна Tauri (R5-3): иконка приложения, название
 * «FinFlow», область перетаскивания и кнопки «свернуть», «развернуть /
 * восстановить», «закрыть». Поведение как у системной панели: перетаскивание
 * за любое место вне кнопок, двойной щелчок — развернуть или восстановить,
 * вид кнопки разворота следует состоянию окна. Панель следует теме
 * интерфейса (токены background/border/foreground) и монтируется на всех
 * экранах: заставка, вход, основное приложение.
 *
 * В браузере панели нет: компонент возвращает null. В окне панель задаёт
 * класс `has-window-titlebar` на <html> — от него зависит переменная
 * `--finflow-titlebar-h` (см. globals.css), на которую опирается раскладка,
 * чтобы содержимое не оказалось под панелью.
 */

/** Кнопка панели заголовка: одинаковый размер и подсветка для всех трёх */
function TitleBarButton({
  label,
  destructive,
  onClick,
  children,
}: {
  label: string
  destructive?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={cn(
        'flex w-11 items-center justify-center text-muted-foreground transition-colors duration-150',
        destructive
          ? 'hover:bg-destructive/90 hover:text-primary-foreground'
          : 'hover:bg-accent/60 hover:text-foreground'
      )}
    >
      {children}
    </button>
  )
}

export function WindowTitleBar() {
  // Окно известно только в Tauri: в браузере панель не рисуется
  const appWindow = useMemo(() => (isDesktop() ? getCurrentWindow() : null), [])
  // Кнопка «развернуть / восстановить» меняет вид по состоянию окна
  const [isMaximized, setIsMaximized] = useState(false)

  useLayoutEffect(() => {
    if (!appWindow) return
    let active = true
    let unlisten: (() => void) | undefined

    // Состояние «развёрнуто» обновляется при каждом изменении размера окна
    // (в том числе перетаскиванием границ) — событие tauri://resize
    const syncMaximized = () => {
      void appWindow.isMaximized().then((value) => {
        if (active) setIsMaximized(value)
      })
    }
    void appWindow
      .onResized(() => syncMaximized())
      .then((stop) => {
        if (active) unlisten = stop
        else void stop()
      })
    syncMaximized()

    // Раскладка (globals.css) опирается на высоту панели через эту переменную
    document.documentElement.classList.add('has-window-titlebar')
    return () => {
      active = false
      if (unlisten) void unlisten()
      document.documentElement.classList.remove('has-window-titlebar')
    }
  }, [appWindow])

  if (!appWindow) return null

  // Перетаскивание за любое место панели вне кнопок; двойной щелчок по фону —
  // развернуть или восстановить. detail !== 1 — второй щелчок двойного,
  // его обработает onDoubleClick.
  const isPanelBackground = (event: React.MouseEvent<HTMLElement>) =>
    (event.target as HTMLElement).closest('button') === null

  const handleMouseDown = (event: React.MouseEvent<HTMLElement>) => {
    if (event.button !== 0 || event.detail !== 1) return
    if (!isPanelBackground(event)) return
    event.preventDefault()
    void appWindow.startDragging()
  }

  const handleDoubleClick = (event: React.MouseEvent<HTMLElement>) => {
    if (!isPanelBackground(event)) return
    void appWindow.toggleMaximize()
  }

  return (
    <header
      onMouseDown={handleMouseDown}
      onDoubleClick={handleDoubleClick}
      className="fixed inset-x-0 top-0 z-[60] flex h-8 select-none items-stretch border-b border-border/50 bg-background text-foreground"
    >
      {/* Марка приложения — как на экране входа: изумрудная плитка с кошельком */}
      <div className="flex items-center gap-2 pl-3 pr-1">
        <div className="flex size-4.5 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-primary to-primary/70 text-primary-foreground">
          <Wallet className="size-3" strokeWidth={2.4} />
        </div>
        <span className="text-xs font-semibold tracking-tight">FinFlow</span>
      </div>

      {/* Остальное место панели — область перетаскивания (обработчики на header) */}
      <div className="flex-1" />

      {/* Кнопки окна: как у системной панели Windows */}
      <div className="flex items-stretch">
        <TitleBarButton label="Свернуть" onClick={() => void appWindow.minimize()}>
          <Minus className="size-4" />
        </TitleBarButton>
        <TitleBarButton
          label={isMaximized ? 'Восстановить' : 'Развернуть'}
          onClick={() => void appWindow.toggleMaximize()}
        >
          {isMaximized ? <Copy className="size-3.5" /> : <Square className="size-3.5" />}
        </TitleBarButton>
        <TitleBarButton destructive label="Закрыть" onClick={() => void appWindow.close()}>
          <X className="size-4" />
        </TitleBarButton>
      </div>
    </header>
  )
}
