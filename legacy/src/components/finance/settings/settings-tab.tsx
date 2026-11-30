'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useTheme } from 'next-themes'
import { motion } from 'framer-motion'
import {
  Settings,
  Trash2,
  RotateCcw,
  Plus,
  Sun,
  Moon,
  Info,
  Tag,
  Database,
  Palette,
  CalendarDays,
  Pencil,
  Eye,
  Check,
  Type,
  ShoppingCart,
  Car,
  Home,
  Gamepad2,
  Heart,
  Shirt,
  GraduationCap,
  Coffee,
  CreditCard,
  MoreHorizontal,
  Briefcase,
  Laptop,
  TrendingUp,
  Gift,
  Star,
  Music,
  Plane,
  Dumbbell,
  Baby,
  Dog,
  Search,
  Upload,
  CircleDollarSign,
  RefreshCw,
  Bell,
  LayoutDashboard,
  Globe,
  FileJson,
  FileSpreadsheet,
  ShieldCheck,
} from 'lucide-react'

import { useFinanceStore } from '@/lib/finance/store'
import { useAuthStore } from '@/lib/finance/auth-store'
import { apiPost } from '@/lib/finance/api'
import { exportToJSON, exportToCSV, downloadFile } from '@/lib/finance/utils'
import type { Category } from '@/lib/finance/types'
import type { TransactionPeriod } from '@/lib/finance/types'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Slider } from '@/components/ui/slider'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useHydrated } from '@/hooks/use-hydrated'
import { useToast } from '@/hooks/use-toast'
import { persistSetting, loadSettingsFromDB, loadAllSettings } from '@/lib/finance/settings-utils'
import { AdminSection } from '@/components/finance/settings/admin-tab'
import { BackupSection } from '@/components/finance/settings/backup-section'

/* ------------------------------------------------------------------ */
/*  Animation variants                                                  */
/* ------------------------------------------------------------------ */
const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.08 },
  },
}

const cardVariants = {
  hidden: { opacity: 0, y: 20, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring' as const, stiffness: 260, damping: 24 },
  },
}

/* ------------------------------------------------------------------ */
/*  Color options for categories                                        */
/* ------------------------------------------------------------------ */
const COLOR_OPTIONS = [
  '#10b981', '#22c55e', '#06b6d4', '#3b82f6', '#6366f1',
  '#8b5cf6', '#a855f7', '#ec4899', '#f43f5e', '#ef4444',
  '#f97316', '#f59e0b', '#eab308', '#84cc16', '#14b8a6',
  '#64748b',
]

/* ------------------------------------------------------------------ */
/*  Accent color presets                                                 */
/* ------------------------------------------------------------------ */
const ACCENT_COLORS = [
  { name: 'Изумруд', hue: 155, chroma: 0.15 },
  { name: 'Бирюза', hue: 175, chroma: 0.15 },
  { name: 'Циан', hue: 195, chroma: 0.15 },
  { name: 'Синий', hue: 235, chroma: 0.15 },
  { name: 'Индиго', hue: 275, chroma: 0.15 },
  { name: 'Фиолет', hue: 300, chroma: 0.15 },
  { name: 'Розовый', hue: 330, chroma: 0.15 },
  { name: 'Красный', hue: 25, chroma: 0.15 },
  { name: 'Оранж', hue: 55, chroma: 0.15 },
  { name: 'Янтарь', hue: 80, chroma: 0.15 },
  { name: 'Сланец', hue: 250, chroma: 0.02 },
] as const

function applyAccentColor(hue: number, chroma: number = 0.15) {
  const root = document.documentElement
  const isDark = root.classList.contains('dark')

  // Theme-aware lightness values:
  // Light mode: darker primary (0.527) with white foreground
  // Dark mode: brighter primary (0.696) with dark foreground
  const primaryLightness = isDark ? 0.696 : 0.527
  const primaryFg = isDark ? 'oklch(0.13 0.003 250)' : 'oklch(0.985 0 0)'
  const chart1Lightness = isDark ? 0.769 : 0.696

  root.style.setProperty('--primary', `oklch(${primaryLightness} ${chroma} ${hue})`)
  root.style.setProperty('--primary-foreground', primaryFg)
  root.style.setProperty('--ring', `oklch(${primaryLightness} ${chroma} ${hue})`)
  root.style.setProperty('--chart-1', `oklch(${chart1Lightness} ${Math.min(chroma + 0.02, 0.17)} ${hue})`)
  root.style.setProperty('--chart-2', `oklch(${primaryLightness} ${chroma} ${hue})`)
  root.style.setProperty('--chart-3', `oklch(0.398 0.07 ${hue})`)
  root.style.setProperty('--sidebar-primary', `oklch(${primaryLightness} ${chroma} ${hue})`)
  root.style.setProperty('--sidebar-primary-foreground', primaryFg)
  root.style.setProperty('--sidebar-ring', `oklch(${primaryLightness} ${chroma} ${hue})`)
}

const ICON_OPTIONS = [
  'ShoppingCart', 'Car', 'Home', 'Gamepad2', 'Heart', 'Shirt',
  'GraduationCap', 'Coffee', 'CreditCard', 'MoreHorizontal',
  'Briefcase', 'Laptop', 'TrendingUp', 'Gift', 'Star',
  'Music', 'Plane', 'Dumbbell', 'Baby', 'Dog',
]

/* ------------------------------------------------------------------ */
/*  Lucide Icon Map                                                     */
/* ------------------------------------------------------------------ */
const LUCIDE_ICON_MAP: Record<string, React.ComponentType<{ className?: string; style?: React.CSSProperties }>> = {
  ShoppingCart, Car, Home, Gamepad2, Heart, Shirt,
  GraduationCap, Coffee, CreditCard, MoreHorizontal,
  Briefcase, Laptop, TrendingUp, Gift, Star,
  Music, Plane, Dumbbell, Baby, Dog,
}

/** Renders a category icon — either a Lucide icon or a custom uploaded image */
function CategoryIcon({ icon, color, className }: { icon: string; color: string; className?: string }) {
  if (icon.startsWith('custom:')) {
    const dataUrl = icon.slice(7)
    return (
      <span
        className="flex items-center justify-center rounded-lg"
        style={{ backgroundColor: `${color}18` }}
      >
        <img src={dataUrl} alt="" className={className ?? 'size-4 object-contain'} />
      </span>
    )
  }
  const IconComponent = LUCIDE_ICON_MAP[icon]
  if (IconComponent) {
    return (
      <span
        className="flex items-center justify-center rounded-lg"
        style={{ backgroundColor: `${color}18` }}
      >
        <IconComponent className={className ?? 'size-4'} style={{ color }} />
      </span>
    )
  }
  return (
    <span
      className="flex items-center justify-center rounded-lg"
      style={{ backgroundColor: `${color}18` }}
    >
      <span className="size-3 rounded-full" style={{ backgroundColor: color }} />
    </span>
  )
}

/* ------------------------------------------------------------------ */
/*  Font family options                                                 */
/* ------------------------------------------------------------------ */
const FONT_FAMILY_OPTIONS = [
  { value: 'system', label: 'Системный', family: 'system-ui, -apple-system, sans-serif' },
  { value: 'Inter', label: 'Inter', family: "'Inter', sans-serif" },
  { value: 'Roboto', label: 'Roboto', family: "'Roboto', sans-serif" },
  { value: 'Open Sans', label: 'Open Sans', family: "'Open Sans', sans-serif" },
  { value: 'Nunito', label: 'Nunito', family: "'Nunito', sans-serif" },
  { value: 'Montserrat', label: 'Montserrat', family: "'Montserrat', sans-serif" },
]

const GOOGLE_FONT_URLS: Record<string, string> = {
  Inter: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap',
  Roboto: 'https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&display=swap',
  'Open Sans': 'https://fonts.googleapis.com/css2?family=Open+Sans:wght@400;500;600;700&display=swap',
  Nunito: 'https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700&display=swap',
  Montserrat: 'https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700&display=swap',
}

function loadGoogleFont(fontName: string) {
  const url = GOOGLE_FONT_URLS[fontName]
  if (!url) return
  const existing = document.querySelector(`link[data-finflow-font="${fontName}"]`)
  if (existing) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = url
  link.setAttribute('data-finflow-font', fontName)
  document.head.appendChild(link)
}

/* ------------------------------------------------------------------ */
/*  Skeleton Loading                                                    */
/* ------------------------------------------------------------------ */
function SettingsSkeleton() {
  return (
    <div className="space-y-6">
      {Array.from({ length: 3 }).map((_, i) => (
        <Card key={i}>
          <CardHeader>
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-3 w-56 mt-1" />
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {Array.from({ length: 4 }).map((_, j) => (
                <Skeleton key={j} className="h-10 w-full" />
              ))}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Add Category Dialog                                                 */
/* ------------------------------------------------------------------ */
function AddCategoryDialog({ onAdd }: { onAdd?: () => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<'income' | 'expense'>('expense')
  const [color, setColor] = useState(COLOR_OPTIONS[0])
  const [icon, setIcon] = useState(ICON_OPTIONS[0])
  const { addCategory } = useFinanceStore()
  const { toast } = useToast()
  const customIconInputRef = useRef<HTMLInputElement>(null)

  const handleCustomIconUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 500 * 1024) {
      toast({ title: 'Файл слишком большой', description: 'Максимум 500 КБ для иконки' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = reader.result as string
      setIcon(`custom:${dataUrl}`)
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return

    addCategory({
      name: name.trim(),
      type,
      color,
      icon,
    })

    toast({
      title: 'Категория добавлена',
      description: `Категория "${name.trim()}" успешно создана`,
    })

    setName('')
    setType('expense')
    setColor(COLOR_OPTIONS[0])
    setIcon(ICON_OPTIONS[0])
    setOpen(false)
    onAdd?.()
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground">
          <Plus className="size-3.5" />
          Добавить
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Новая категория</DialogTitle>
            <DialogDescription>
              Создайте пользовательскую категорию для учёта операций
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Name */}
            <div className="space-y-2">
              <Label htmlFor="cat-name">Название</Label>
              <Input
                id="cat-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Например: Питомцы"
                required
              />
            </div>

            {/* Type */}
            <div className="space-y-2">
              <Label>Тип</Label>
              <Select value={type} onValueChange={(v) => setType(v as 'income' | 'expense')}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="expense">Расход</SelectItem>
                  <SelectItem value="income">Доход</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Color */}
            <div className="space-y-2">
              <Label>Цвет</Label>
              <div className="flex flex-wrap gap-2">
                {COLOR_OPTIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`size-8 rounded-full border-2 transition-all duration-150 ${
                      color === c
                        ? 'border-foreground scale-110'
                        : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            {/* Icon */}
            <div className="space-y-2">
              <Label>Иконка</Label>
              <div className="flex items-center gap-2">
                <Select value={icon.startsWith('custom:') ? '__custom__' : icon} onValueChange={(v) => {
                  if (v !== '__custom__') setIcon(v)
                }}>
                  <SelectTrigger className="flex-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ICON_OPTIONS.map((ic) => {
                      const Ic = LUCIDE_ICON_MAP[ic]
                      return (
                        <SelectItem key={ic} value={ic}>
                          <div className="flex items-center gap-2">
                            {Ic && <Ic className="size-3.5" />}
                            <span>{ic}</span>
                          </div>
                        </SelectItem>
                      )
                    })}
                    {icon.startsWith('custom:') && (
                      <SelectItem value="__custom__" disabled>
                        <div className="flex items-center gap-2">
                          <img src={icon.slice(7)} alt="" className="size-3.5 object-contain" />
                          <span>Пользовательский</span>
                        </div>
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 shrink-0"
                  onClick={() => customIconInputRef.current?.click()}
                >
                  <Upload className="size-3.5" />
                  Загрузить
                </Button>
                <input
                  ref={customIconInputRef}
                  type="file"
                  accept=".png,.ico,.svg"
                  className="hidden"
                  onChange={handleCustomIconUpload}
                />
              </div>
            </div>

            {/* Preview */}
            <div className="space-y-2">
              <Label>Предпросмотр</Label>
              <div className="flex items-center gap-3 rounded-lg border border-border/50 p-3">
                <CategoryIcon icon={icon} color={color} className="size-4" />
                <span className="text-sm font-medium">
                  {name || 'Название'}
                </span>
                <Badge
                  variant="secondary"
                  className="ml-auto text-[10px]"
                >
                  {type === 'income' ? 'Доход' : 'Расход'}
                </Badge>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Отмена
            </Button>
            <Button type="submit" disabled={!name.trim()} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              Создать
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ------------------------------------------------------------------ */
/*  Edit Category Dialog                                                */
/* ------------------------------------------------------------------ */
function EditCategoryDialog({
  category,
  open,
  onOpenChange,
}: {
  category: Category | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [name, setName] = useState('')
  const [color, setColor] = useState('')
  const [icon, setIcon] = useState('')
  const { updateCategory } = useFinanceStore()
  const { toast } = useToast()
  const customIconInputRef = useRef<HTMLInputElement>(null)

  // Reset form when category changes
  React.useEffect(() => {
    if (category) {
      setName(category.name)
      setColor(category.color)
      setIcon(category.icon)
    }
  }, [category])

  if (!category) return null

  const handleCustomIconUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 500 * 1024) {
      toast({ title: 'Файл слишком большой', description: 'Максимум 500 КБ для иконки' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = reader.result as string
      setIcon(`custom:${dataUrl}`)
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return

    updateCategory(category.id, {
      name: name.trim(),
      color,
      icon,
    })

    toast({
      title: 'Категория обновлена',
      description: `Категория "${name.trim()}" обновлена`,
    })

    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Редактировать категорию</DialogTitle>
            <DialogDescription>
              Измените название, цвет или иконку категории
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Название</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <Label>Цвет</Label>
              <div className="flex flex-wrap gap-2">
                {COLOR_OPTIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`size-8 rounded-full border-2 transition-all duration-150 ${
                      color === c
                        ? 'border-foreground scale-110'
                        : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Иконка</Label>
              <div className="flex items-center gap-2">
                <Select value={icon.startsWith('custom:') ? '__custom__' : icon} onValueChange={(v) => {
                  if (v !== '__custom__') setIcon(v)
                }}>
                  <SelectTrigger className="flex-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ICON_OPTIONS.map((ic) => {
                      const Ic = LUCIDE_ICON_MAP[ic]
                      return (
                        <SelectItem key={ic} value={ic}>
                          <div className="flex items-center gap-2">
                            {Ic && <Ic className="size-3.5" />}
                            <span>{ic}</span>
                          </div>
                        </SelectItem>
                      )
                    })}
                    {icon.startsWith('custom:') && (
                      <SelectItem value="__custom__" disabled>
                        <div className="flex items-center gap-2">
                          <img src={icon.slice(7)} alt="" className="size-3.5 object-contain" />
                          <span>Пользовательский</span>
                        </div>
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 shrink-0"
                  onClick={() => customIconInputRef.current?.click()}
                >
                  <Upload className="size-3.5" />
                  Загрузить
                </Button>
                <input
                  ref={customIconInputRef}
                  type="file"
                  accept=".png,.ico,.svg"
                  className="hidden"
                  onChange={handleCustomIconUpload}
                />
              </div>
            </div>

            {/* Preview */}
            <div className="space-y-2">
              <Label>Предпросмотр</Label>
              <div className="flex items-center gap-3 rounded-lg border border-border/50 p-3">
                <CategoryIcon icon={icon} color={color} className="size-4" />
                <span className="text-sm font-medium">{name || 'Название'}</span>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
            <Button type="submit" disabled={!name.trim()} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              Сохранить
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ------------------------------------------------------------------ */
/*  Delete Category Confirmation Dialog                                  */
/* ------------------------------------------------------------------ */
function DeleteCategoryDialog({
  category,
  categories,
  open,
  onOpenChange,
}: {
  category: Category | null
  categories: Category[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [deleteAction, setDeleteAction] = useState<'delete' | 'move'>('move')
  const [targetCategoryId, setTargetCategoryId] = useState<string>('')
  const { initializeFromDB } = useFinanceStore()
  const { toast } = useToast()

  const sameTypeCategories = categories.filter(
    (c) => c.id !== category?.id && c.type === category?.type
  )

  React.useEffect(() => {
    if (sameTypeCategories.length > 0 && !targetCategoryId) {
      setTargetCategoryId(sameTypeCategories[0].id)
    }
  }, [category, sameTypeCategories, targetCategoryId])

  if (!category) return null

  const handleDelete = async () => {
    try {
      await apiPost('deleteCategoryWithAction', {
        id: category.id,
        deleteMode: deleteAction === 'move' ? 'move' : 'delete',
        targetCategoryId: deleteAction === 'move' ? targetCategoryId : undefined,
      })
    } catch {
      // proceed with local update
    }

    await initializeFromDB()

    toast({
      title: 'Категория удалена',
      description: deleteAction === 'move'
        ? `Данные перенесены в другую категорию`
        : `Все данные в категории "${category.name}" удалены`,
    })

    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Удалить категорию «{category.name}»?</DialogTitle>
          <DialogDescription>
            В этой категории могут быть транзакции и бюджеты. Выберите, что с ними сделать.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-4">
          <button
            type="button"
            onClick={() => setDeleteAction('move')}
            className={`w-full flex items-start gap-3 rounded-lg border p-3 text-left transition-all ${
              deleteAction === 'move'
                ? 'border-primary bg-primary/5'
                : 'border-border/50 hover:border-border'
            }`}
          >
            <div className={`mt-0.5 flex size-4 items-center justify-center rounded-full border-2 ${
              deleteAction === 'move' ? 'border-primary bg-primary' : 'border-muted-foreground/40'
            }`}>
              {deleteAction === 'move' && <div className="size-1.5 rounded-full bg-primary-foreground" />}
            </div>
            <div>
              <p className="text-sm font-medium">Перенести в другую категорию</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Транзакции и бюджеты будут перемещены
              </p>
            </div>
          </button>

          {deleteAction === 'move' && sameTypeCategories.length > 0 && (
            <div className="pl-7">
              <Select value={targetCategoryId} onValueChange={setTargetCategoryId}>
                <SelectTrigger>
                  <SelectValue placeholder="Выберите категорию" />
                </SelectTrigger>
                <SelectContent>
                  {sameTypeCategories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <div className="flex items-center gap-2">
                        <span className="size-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                        {c.name}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {deleteAction === 'move' && sameTypeCategories.length === 0 && (
            <p className="pl-7 text-xs text-muted-foreground">
              Нет других категорий этого типа для переноса
            </p>
          )}

          <button
            type="button"
            onClick={() => setDeleteAction('delete')}
            className={`w-full flex items-start gap-3 rounded-lg border p-3 text-left transition-all ${
              deleteAction === 'delete'
                ? 'border-destructive bg-destructive/5'
                : 'border-border/50 hover:border-border'
            }`}
          >
            <div className={`mt-0.5 flex size-4 items-center justify-center rounded-full border-2 ${
              deleteAction === 'delete' ? 'border-destructive bg-destructive' : 'border-muted-foreground/40'
            }`}>
              {deleteAction === 'delete' && <div className="size-1.5 rounded-full bg-destructive-foreground" />}
            </div>
            <div>
              <p className="text-sm font-medium text-destructive">Удалить данные</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Все транзакции и бюджеты в этой категории будут удалены безвозвратно
              </p>
            </div>
          </button>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button
            type="button"
            variant={deleteAction === 'delete' ? 'destructive' : 'default'}
            onClick={handleDelete}
            disabled={deleteAction === 'move' && !targetCategoryId}
          >
            {deleteAction === 'move' ? 'Перенести и удалить' : 'Удалить всё'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ------------------------------------------------------------------ */
/*  Category Management Modal                                           */
/* ------------------------------------------------------------------ */
function CategoryManagementModal({
  open,
  onOpenChange,
  categories,
  transactions,
  onEdit,
  onDelete,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  categories: Category[]
  transactions: { categoryId: string }[]
  onEdit: (cat: Category) => void
  onDelete: (cat: Category) => void
}) {
  const [search, setSearch] = useState('')

  // Count transactions per category
  const transactionCounts = new Map<string, number>()
  for (const t of transactions) {
    transactionCounts.set(t.categoryId, (transactionCounts.get(t.categoryId) || 0) + 1)
  }

  const expenseCategories = categories.filter((c) => c.type === 'expense')
  const incomeCategories = categories.filter((c) => c.type === 'income')

  const filterCats = (cats: Category[]) => {
    if (!search.trim()) return cats
    const q = search.toLowerCase()
    return cats.filter((c) => c.name.toLowerCase().includes(q))
  }

  const renderCategoryCard = (cat: Category) => {
    const txCount = transactionCounts.get(cat.id) || 0
    return (
      <div
        key={cat.id}
        className="group flex items-center gap-3 rounded-lg border border-border/50 p-3 transition-all duration-200 hover:border-border hover:shadow-sm"
      >
        <CategoryIcon icon={cat.icon} color={cat.color} className="size-4" />
        <div className="flex-1 min-w-0">
          <span className="text-sm font-medium truncate block">{cat.name}</span>
          {txCount > 0 && (
            <span className="text-[10px] text-muted-foreground">{txCount} транз.</span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="size-7 opacity-0 group-hover:opacity-100 transition-opacity duration-150 text-muted-foreground hover:text-foreground"
            onClick={() => onEdit(cat)}
          >
            <Pencil className="size-3" />
            <span className="sr-only">Редактировать {cat.name}</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7 opacity-0 group-hover:opacity-100 transition-opacity duration-150 text-muted-foreground hover:text-destructive"
            onClick={() => onDelete(cat)}
          >
            <Trash2 className="size-3" />
            <span className="sr-only">Удалить {cat.name}</span>
          </Button>
        </div>
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="flex items-center gap-2">
                <Tag className="size-4.5 text-primary" />
                Управление категориями
              </DialogTitle>
              <DialogDescription>
                Создание, редактирование и удаление категорий
              </DialogDescription>
            </div>
            <AddCategoryDialog />
          </div>
        </DialogHeader>

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск категорий..."
            className="pl-9"
          />
        </div>

        <Tabs defaultValue="expense" className="w-full">
          <TabsList className="w-full">
            <TabsTrigger value="expense" className="flex-1">
              Расходы ({expenseCategories.length})
            </TabsTrigger>
            <TabsTrigger value="income" className="flex-1">
              Доходы ({incomeCategories.length})
            </TabsTrigger>
          </TabsList>
          <TabsContent value="expense">
            <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 max-h-96 overflow-y-auto custom-scrollbar-list pt-2">
              {filterCats(expenseCategories).map(renderCategoryCard)}
              {filterCats(expenseCategories).length === 0 && (
                <p className="col-span-2 text-sm text-muted-foreground text-center py-8">
                  {search ? 'Ничего не найдено' : 'Нет категорий расходов'}
                </p>
              )}
            </div>
          </TabsContent>
          <TabsContent value="income">
            <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 max-h-96 overflow-y-auto custom-scrollbar-list pt-2">
              {filterCats(incomeCategories).map(renderCategoryCard)}
              {filterCats(incomeCategories).length === 0 && (
                <p className="col-span-2 text-sm text-muted-foreground text-center py-8">
                  {search ? 'Ничего не найдено' : 'Нет категорий доходов'}
                </p>
              )}
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Закрыть
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ------------------------------------------------------------------ */
/*  Sub-tab definitions                                                 */
/* ------------------------------------------------------------------ */
type SettingsSubTab = 'categories' | 'general' | 'appearance' | 'notifications' | 'data' | 'currency' | 'admin' | 'about'

const SETTINGS_SUB_TABS: { value: SettingsSubTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { value: 'categories', label: 'Категории', icon: Tag },
  { value: 'general', label: 'Общие', icon: LayoutDashboard },
  { value: 'appearance', label: 'Внешний вид', icon: Palette },
  { value: 'notifications', label: 'Уведомления', icon: Bell },
  { value: 'data', label: 'Данные', icon: Database },
  { value: 'currency', label: 'Валюта', icon: CircleDollarSign },
  { value: 'admin', label: 'Администрирование', icon: ShieldCheck },
  { value: 'about', label: 'О приложении', icon: Info },
]

/* ------------------------------------------------------------------ */
/*  Main Component                                                      */
/* ------------------------------------------------------------------ */
export function SettingsTab() {
  const hydrated = useHydrated()
  const { resolvedTheme, setTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const { toast } = useToast()
  const isAdmin = useAuthStore((s) => s.isAdmin)

  const {
    accounts,
    transactions,
    categories,
    budgets,
    goals,
    recurringTransactions,
    transactionPeriod,
    resetData,
    clearAllData,
    setTransactionPeriod,
  } = useFinanceStore()

  // Active sub-tab
  const [activeSubTab, setActiveSubTab] = useState<SettingsSubTab>('categories')

  // «Администрирование» — только для администратора (сервер всё равно проверяет права)
  const visibleSubTabs = React.useMemo(
    () => SETTINGS_SUB_TABS.filter((tab) => tab.value !== 'admin' || isAdmin),
    [isAdmin]
  )

  // Category edit/delete state
  const [editingCategory, setEditingCategory] = useState<Category | null>(null)
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [deletingCategory, setDeletingCategory] = useState<Category | null>(null)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)

  // Category management modal
  const [categoryModalOpen, setCategoryModalOpen] = useState(false)

  // Currency state — persisted to localStorage
  const [baseCurrency, setBaseCurrency] = useState<string>(() => {
    if (typeof window === 'undefined') return 'RUB'
    return localStorage.getItem('finflow-base-currency') || 'RUB'
  })
  const [currencyConverterEnabled, setCurrencyConverterEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    return localStorage.getItem('finflow-currency-enabled') === 'true'
  })

  // Persist currency settings to localStorage + DB
  React.useEffect(() => {
    localStorage.setItem('finflow-currency-enabled', String(currencyConverterEnabled))
    persistSetting('currency-enabled', String(currencyConverterEnabled))
  }, [currencyConverterEnabled])
  React.useEffect(() => {
    localStorage.setItem('finflow-base-currency', baseCurrency)
    persistSetting('base-currency', baseCurrency)
  }, [baseCurrency])

  // Display settings state — persisted to DB
  const [displaySettings, setDisplaySettings] = useState({
    showAccountType: true,
    showAccountColor: true,
    groupTransactionsByDate: true,
    showTransactionCategory: true,
    showBudgetProgress: true,
  })

  const toggleDisplaySetting = useCallback((key: keyof typeof displaySettings) => {
    setDisplaySettings((prev) => {
      const newVal = !prev[key]
      persistSetting(`display-${key}`, String(newVal))
      return { ...prev, [key]: newVal }
    })
  }, [])

  // ─── General settings state ──────────────────────────────────
  const [defaultTab, setDefaultTab] = useState<string>(() => {
    if (typeof window === 'undefined') return 'dashboard'
    return localStorage.getItem('finflow-default-tab') || 'dashboard'
  })
  const [transactionPeriodSetting, setTransactionPeriodSetting] = useState<string>(() => {
    if (typeof window === 'undefined') return 'this-month'
    return localStorage.getItem('finflow-transaction-period') || 'this-month'
  })
  const [numberFormat, setNumberFormat] = useState<string>(() => {
    if (typeof window === 'undefined') return 'russian'
    return localStorage.getItem('finflow-number-format') || 'russian'
  })
  const [dateFormat, setDateFormat] = useState<string>(() => {
    if (typeof window === 'undefined') return 'dd.mm.yyyy'
    return localStorage.getItem('finflow-date-format') || 'dd.mm.yyyy'
  })
  const [weekStart, setWeekStart] = useState<string>(() => {
    if (typeof window === 'undefined') return 'monday'
    return localStorage.getItem('finflow-week-start') || 'monday'
  })
  const [confirmDelete, setConfirmDelete] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true
    return localStorage.getItem('finflow-confirm-delete') !== 'false'
  })

  // ─── Notifications settings state ─────────────────────────────
  const [budgetNotifications, setBudgetNotifications] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true
    return localStorage.getItem('finflow-budget-notifications') !== 'false'
  })
  const [creditReminders, setCreditReminders] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true
    return localStorage.getItem('finflow-credit-reminders') !== 'false'
  })
  const [reminderDays, setReminderDays] = useState<string>(() => {
    if (typeof window === 'undefined') return '7'
    return localStorage.getItem('finflow-reminder-days') || '7'
  })
  const [notificationSound, setNotificationSound] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    return localStorage.getItem('finflow-notification-sound') === 'true'
  })

  // Typography state — initialize from localStorage
  const [fontSize, setFontSize] = useState<number>(() => {
    if (typeof window === 'undefined') return 16
    const saved = localStorage.getItem('finflow-font-size')
    return saved ? parseInt(saved, 10) : 16
  })

  const [uiScale, setUiScale] = useState<number>(() => {
    if (typeof window === 'undefined') return 100
    const saved = localStorage.getItem('finflow-ui-scale')
    return saved ? parseInt(saved, 10) : 100
  })

  const [fontFamily, setFontFamily] = useState<string>(() => {
    if (typeof window === 'undefined') return 'system'
    return localStorage.getItem('finflow-font-family') || 'system'
  })

  const [customFontName, setCustomFontName] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null
    return localStorage.getItem('finflow-custom-font-name')
  })

  const customFontInputRef = useRef<HTMLInputElement>(null)

  // Accent color state — initialize from localStorage
  const [activeAccentHue, setActiveAccentHue] = useState<number>(() => {
    if (typeof window === 'undefined') return 155
    try {
      const saved = localStorage.getItem('finflow-accent-color')
      if (saved) {
        const parsed = JSON.parse(saved) as { hue: number; chroma: number }
        return parsed.hue
      }
    } catch {
      // ignore
    }
    return 155
  })

  // Apply saved settings on mount & re-apply when theme changes
  useEffect(() => {
    try {
      const saved = localStorage.getItem('finflow-accent-color')
      if (saved) {
        const parsed = JSON.parse(saved) as { hue: number; chroma: number }
        applyAccentColor(parsed.hue, parsed.chroma)
      }
    } catch {
      // ignore parse errors
    }
  }, [resolvedTheme])

  // Apply typography settings on mount
  useEffect(() => {
    // Font size
    const savedFontSize = localStorage.getItem('finflow-font-size')
    if (savedFontSize) {
      const size = parseInt(savedFontSize, 10)
      document.documentElement.style.fontSize = `${size}px`
    }
    // UI scale
    const savedScale = localStorage.getItem('finflow-ui-scale')
    if (savedScale) {
      const scale = parseInt(savedScale, 10)
      document.documentElement.style.zoom = `${scale / 100}`
    }
    // Font family
    const savedFont = localStorage.getItem('finflow-font-family')
    if (savedFont) {
      if (savedFont === '__custom__') {
        const savedCustomFont = localStorage.getItem('finflow-custom-font-data')
        if (savedCustomFont) {
          // Register custom font-face
          const style = document.createElement('style')
          style.textContent = `@font-face { font-family: 'FinFlowCustom'; src: url(${savedCustomFont}); }`
          document.head.appendChild(style)
          document.documentElement.style.fontFamily = "'FinFlowCustom', sans-serif"
        }
      } else {
        const option = FONT_FAMILY_OPTIONS.find((o) => o.value === savedFont)
        if (option) {
          if (savedFont !== 'system') {
            loadGoogleFont(savedFont)
          }
          document.documentElement.style.fontFamily = option.family
        }
      }
    }
  }, [])

  const handleFontSizeChange = useCallback((value: number[]) => {
    const size = value[0]
    setFontSize(size)
    document.documentElement.style.fontSize = `${size}px`
    localStorage.setItem('finflow-font-size', String(size))
    persistSetting('font-size', String(size))
  }, [])

  const handleUiScaleChange = useCallback((value: number[]) => {
    const scale = value[0]
    setUiScale(scale)
    document.documentElement.style.zoom = `${scale / 100}`
    localStorage.setItem('finflow-ui-scale', String(scale))
    persistSetting('ui-scale', String(scale))
  }, [])

  const handleFontFamilyChange = useCallback((value: string) => {
    if (value === '__custom__') {
      // Already applied via custom font
      setFontFamily('__custom__')
      localStorage.setItem('finflow-font-family', '__custom__')
      persistSetting('font-family', '__custom__')
      const savedCustomFont = localStorage.getItem('finflow-custom-font-data')
      if (savedCustomFont) {
        const style = document.createElement('style')
        style.textContent = `@font-face { font-family: 'FinFlowCustom'; src: url(${savedCustomFont}); }`
        document.head.appendChild(style)
        document.documentElement.style.fontFamily = "'FinFlowCustom', sans-serif"
      }
      return
    }
    setFontFamily(value)
    localStorage.setItem('finflow-font-family', value)
    persistSetting('font-family', value)
    if (value === 'system') {
      document.documentElement.style.fontFamily = 'system-ui, -apple-system, sans-serif'
    } else {
      loadGoogleFont(value)
      const option = FONT_FAMILY_OPTIONS.find((o) => o.value === value)
      if (option) {
        document.documentElement.style.fontFamily = option.family
      }
    }
  }, [])

  const handleCustomFontUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      toast({ title: 'Файл слишком большой', description: 'Максимум 2 МБ для шрифта' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = reader.result as string
      // Store in localStorage
      try {
        localStorage.setItem('finflow-custom-font-data', dataUrl)
      } catch {
        toast({ title: 'Ошибка', description: 'Не удалось сохранить шрифт. Возможно, файл слишком большой.' })
        return
      }
      // Register font-face
      const style = document.createElement('style')
      style.textContent = `@font-face { font-family: 'FinFlowCustom'; src: url(${dataUrl}); }`
      document.head.appendChild(style)
      document.documentElement.style.fontFamily = "'FinFlowCustom', sans-serif"
      setFontFamily('__custom__')
      setCustomFontName(file.name)
      localStorage.setItem('finflow-font-family', '__custom__')
      persistSetting('font-family', '__custom__')
      localStorage.setItem('finflow-custom-font-name', file.name)
      persistSetting('custom-font-name', file.name)
      toast({ title: 'Шрифт загружен', description: `Шрифт "${file.name}" применён` })
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }, [toast])

  const handleResetData = async () => {
    await resetData()
    toast({
      title: isAdmin ? 'Данные сброшены' : 'Демо-данные созданы',
      description: isAdmin
        ? 'Данные успешно восстановлены до демо-значений'
        : 'Ваши данные заменены демонстрационным набором',
    })
  }

  const handleClearAll = async () => {
    await clearAllData()
    toast({
      title: 'Данные очищены',
      description: isAdmin
        ? 'Все данные удалены. Категории по умолчанию сохранены.'
        : 'Ваши данные удалены. Категории по умолчанию сохранены.',
    })
  }

  const handleExportJSONLocal = useCallback(() => {
    const json = exportToJSON(accounts, transactions, categories)
    downloadFile(json, `finflow-export-${new Date().toISOString().slice(0, 10)}.json`, 'application/json')
  }, [accounts, transactions, categories])

  const handleExportCSVLocal = useCallback(() => {
    const csv = exportToCSV(transactions, categories, accounts)
    downloadFile(csv, `finflow-export-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8')
  }, [accounts, transactions, categories])

  const handleDeleteCategory = async (cat: Category) => {
    setDeletingCategory(cat)
    setDeleteDialogOpen(true)
  }

  const handleEditCategory = (cat: Category) => {
    setEditingCategory(cat)
    setEditDialogOpen(true)
  }

  const handleThemeToggle = () => {
    setTheme(isDark ? 'light' : 'dark')
    toast({
      title: isDark ? 'Светлая тема' : 'Тёмная тема',
      description: 'Тема оформления изменена',
    })
  }

  const handleAccentColorChange = (hue: number, chroma: number) => {
    setActiveAccentHue(hue)
    applyAccentColor(hue, chroma)
    localStorage.setItem('finflow-accent-color', JSON.stringify({ hue, chroma }))
    persistSetting('accent-color', JSON.stringify({ hue, chroma }))
  }

  // Load settings from DB on mount — DB values override localStorage
  useEffect(() => {
    if (!hydrated) return
    loadAllSettings().then((db) => {
      // Helper: get DB value or fall back to localStorage
      const get = (key: string): string | undefined => {
        if (db[key] !== undefined) return db[key]
        const ls = localStorage.getItem(`finflow-${key}`)
        return ls ?? undefined
      }

      // Accent color
      const accentVal = get('accent-color')
      if (accentVal) {
        try {
          const parsed = JSON.parse(accentVal) as { hue: number; chroma: number }
          applyAccentColor(parsed.hue, parsed.chroma)
          setActiveAccentHue(parsed.hue)
        } catch { /* ignore */ }
      }

      // Typography
      const fsVal = get('font-size')
      if (fsVal) {
        const size = parseInt(fsVal, 10)
        if (!isNaN(size)) { setFontSize(size); document.documentElement.style.fontSize = `${size}px` }
      }
      const scaleVal = get('ui-scale')
      if (scaleVal) {
        const scale = parseInt(scaleVal, 10)
        if (!isNaN(scale)) { setUiScale(scale); document.documentElement.style.zoom = `${scale / 100}` }
      }
      const ffVal = get('font-family')
      if (ffVal) {
        setFontFamily(ffVal)
        if (ffVal === '__custom__') {
          const customData = get('custom-font-data')
          if (customData) {
            const style = document.createElement('style')
            style.textContent = `@font-face { font-family: 'FinFlowCustom'; src: url(${customData}); }`
            document.head.appendChild(style)
            document.documentElement.style.fontFamily = "'FinFlowCustom', sans-serif"
          }
        } else {
          const option = FONT_FAMILY_OPTIONS.find((o) => o.value === ffVal)
          if (option) {
            if (ffVal !== 'system') loadGoogleFont(ffVal)
            document.documentElement.style.fontFamily = option.family
          }
        }
      }
      const cfnVal = get('custom-font-name')
      if (cfnVal) setCustomFontName(cfnVal)

      // Currency
      const bcVal = get('base-currency')
      if (bcVal) setBaseCurrency(bcVal)
      const ceVal = get('currency-enabled')
      if (ceVal !== undefined) setCurrencyConverterEnabled(ceVal === 'true')

      // Display settings
      const displayKeys = ['showAccountType', 'showAccountColor', 'groupTransactionsByDate', 'showTransactionCategory', 'showBudgetProgress'] as const
      setDisplaySettings((prev) => {
        const next = { ...prev }
        for (const dk of displayKeys) {
          const val = get(`display-${dk}`)
          if (val !== undefined) (next as Record<string, boolean>)[dk] = val === 'true'
        }
        return next
      })

      // General settings
      const dtVal = get('default-tab')
      if (dtVal) setDefaultTab(dtVal)
      const tpVal = get('transaction-period')
      if (tpVal) { setTransactionPeriodSetting(tpVal); setTransactionPeriod(tpVal as TransactionPeriod) }
      const nfVal = get('number-format')
      if (nfVal) setNumberFormat(nfVal)
      const dfVal = get('date-format')
      if (dfVal) setDateFormat(dfVal)
      const wsVal = get('week-start')
      if (wsVal) setWeekStart(wsVal)
      const cdVal = get('confirm-delete')
      if (cdVal !== undefined) setConfirmDelete(cdVal !== 'false')

      // Notifications settings
      const bnVal = get('budget-notifications')
      if (bnVal !== undefined) setBudgetNotifications(bnVal !== 'false')
      const crVal = get('credit-reminders')
      if (crVal !== undefined) setCreditReminders(crVal !== 'false')
      const rdVal = get('reminder-days')
      if (rdVal) setReminderDays(rdVal)
      const nsVal = get('notification-sound')
      if (nsVal !== undefined) setNotificationSound(nsVal === 'true')
    })
  }, [hydrated, setTransactionPeriod])

  if (!hydrated) {
    return <SettingsSkeleton />
  }

  const transactionCounts = new Map<string, number>()
  for (const t of transactions) {
    transactionCounts.set(t.categoryId, (transactionCounts.get(t.categoryId) || 0) + 1)
  }

  return (
    <motion.div
      className="space-y-6"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      {/* ─────────── Sub-tab Navigation (sticky) ─────────── */}
      {/* Desktop: horizontal tabs / Mobile: Select dropdown */}
      <div className="sticky top-0 z-10 bg-background -mx-1 px-1 py-1 border-b border-border/40 shrink-0">
        {/* Mobile Select dropdown */}
        <div className="sm:hidden">
          <Select value={activeSubTab} onValueChange={(v) => setActiveSubTab(v as SettingsSubTab)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {visibleSubTabs.map((tab) => {
                const TabIcon = tab.icon
                return (
                  <SelectItem key={tab.value} value={tab.value}>
                    <div className="flex items-center gap-2">
                      <TabIcon className="size-3.5" />
                      <span>{tab.label}</span>
                    </div>
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
        </div>

        {/* Desktop horizontal tabs */}
        <div className="hidden sm:block">
          <Tabs value={activeSubTab} onValueChange={(v) => setActiveSubTab(v as SettingsSubTab)}>
            <TabsList className="w-full">
              {visibleSubTabs.map((tab) => {
                const TabIcon = tab.icon
                return (
                  <TabsTrigger key={tab.value} value={tab.value} className="flex-1 gap-1.5">
                    <TabIcon className="size-3.5" />
                    <span className="hidden lg:inline">{tab.label}</span>
                  </TabsTrigger>
                )
              })}
            </TabsList>
          </Tabs>
        </div>
      </div>

      {/* ─────────── Tab Content ─────────── */}
      {activeSubTab === 'categories' && (
        <motion.div
          key="categories"
          className="space-y-6"
          variants={containerVariants}
          initial="hidden"
          animate="visible"
        >
          {/* Category Management Card */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Tag className="size-4.5 text-primary" />
                  <div>
                    <CardTitle className="text-base">Категории</CardTitle>
                    <CardDescription>
                      Управление категориями доходов и расходов
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-3">
                  <Button
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => setCategoryModalOpen(true)}
                  >
                    <Tag className="size-3.5" />
                    Управление категориями
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground mt-2">
                  {categories.length} категорий · {
                    categories.filter((c) => c.type === 'expense').length
                  } расходов · {
                    categories.filter((c) => c.type === 'income').length
                  } доходов
                </p>
              </CardContent>
            </Card>
          </motion.div>

          {/* Transaction Display Card */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <CalendarDays className="size-4.5 text-primary" />
                  <div>
                    <CardTitle className="text-base">Отображение транзакций</CardTitle>
                    <CardDescription>
                      Период транзакций по умолчанию во вкладке &laquo;Транзакции&raquo;
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid gap-2 sm:grid-cols-3">
                  {([
                    { value: 'this-month' as TransactionPeriod, label: 'Текущий месяц', desc: 'Показывать транзакции за текущий месяц' },
                    { value: 'this-year' as TransactionPeriod, label: 'Текущий год', desc: 'Показывать транзакции за текущий год' },
                    { value: 'all-time' as TransactionPeriod, label: 'Всё время', desc: 'Показывать все транзакции' },
                  ]).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setTransactionPeriod(option.value)}
                      className={`flex flex-col items-start gap-1 rounded-lg border p-4 text-left transition-all duration-200 hover:border-border hover:shadow-sm ${
                        transactionPeriod === option.value
                          ? 'border-primary bg-primary/5 shadow-sm'
                          : 'border-border/50'
                      }`}
                    >
                      <div className="flex items-center gap-2 w-full">
                        <div
                          className={`flex size-4 items-center justify-center rounded-full border-2 transition-colors ${
                            transactionPeriod === option.value
                              ? 'border-primary bg-primary'
                              : 'border-muted-foreground/40'
                          }`}
                        >
                          {transactionPeriod === option.value && (
                            <div className="size-1.5 rounded-full bg-primary-foreground" />
                          )}
                        </div>
                        <span className="text-sm font-medium">{option.label}</span>
                      </div>
                      <span className="text-xs text-muted-foreground ml-6">{option.desc}</span>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Display Settings Placeholder */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Eye className="size-4.5 text-primary" />
                  <div>
                    <CardTitle className="text-base">Настройки отображения</CardTitle>
                    <CardDescription>
                      Настройте вид элементов в разделах приложения
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">Показывать тип счёта</p>
                    <p className="text-xs text-muted-foreground">Отображать тип рядом с названием счёта</p>
                  </div>
                  <Switch
                    checked={displaySettings.showAccountType}
                    onCheckedChange={() => toggleDisplaySetting('showAccountType')}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">Показывать цвет</p>
                    <p className="text-xs text-muted-foreground">Цветовая метка для каждого счёта</p>
                  </div>
                  <Switch
                    checked={displaySettings.showAccountColor}
                    onCheckedChange={() => toggleDisplaySetting('showAccountColor')}
                  />
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </motion.div>
      )}

      {activeSubTab === 'general' && (
        <motion.div
          key="general"
          className="space-y-6"
          variants={containerVariants}
          initial="hidden"
          animate="visible"
        >
          {/* Startup & Navigation Card */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <LayoutDashboard className="size-4.5 text-primary" />
                  <div>
                    <CardTitle className="text-base">Запуск и навигация</CardTitle>
                    <CardDescription>
                      Настройки запуска приложения и навигации
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Default tab on startup */}
                <div className="space-y-3">
                  <Label>Вкладка при запуске</Label>
                  <Select value={defaultTab} onValueChange={(v) => { setDefaultTab(v); persistSetting('default-tab', v) }}>
                    <SelectTrigger className="w-full sm:w-64">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="dashboard">Обзор</SelectItem>
                      <SelectItem value="transactions">Транзакции</SelectItem>
                      <SelectItem value="accounts">Счета</SelectItem>
                      <SelectItem value="budgets">Бюджеты</SelectItem>
                      <SelectItem value="analytics">Аналитика</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Вкладка, которая открывается при запуске приложения
                  </p>
                </div>

                {/* Default transaction period */}
                <div className="space-y-3">
                  <Label>Период транзакций по умолчанию</Label>
                  <Select value={transactionPeriodSetting} onValueChange={(v) => {
                    setTransactionPeriodSetting(v)
                    setTransactionPeriod(v as TransactionPeriod)
                    persistSetting('transaction-period', v)
                  }}>
                    <SelectTrigger className="w-full sm:w-64">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="this-month">Этот месяц</SelectItem>
                      <SelectItem value="last-month">Прошлый месяц</SelectItem>
                      <SelectItem value="last-3-months">Последние 3 мес.</SelectItem>
                      <SelectItem value="this-year">Этот год</SelectItem>
                      <SelectItem value="all-time">Всё время</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Период, отображаемый во вкладке «Транзакции» по умолчанию
                  </p>
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Formatting & Locale Card */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Globe className="size-4.5 text-primary" />
                  <div>
                    <CardTitle className="text-base">Формат и язык</CardTitle>
                    <CardDescription>
                      Настройки формата чисел, дат и календаря
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Number format */}
                <div className="space-y-3">
                  <Label>Формат чисел</Label>
                  <Select value={numberFormat} onValueChange={(v) => { setNumberFormat(v); persistSetting('number-format', v) }}>
                    <SelectTrigger className="w-full sm:w-64">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="russian">1 234,56 ₽ Русский</SelectItem>
                      <SelectItem value="english">1,234.56 ₽ Английский</SelectItem>
                      <SelectItem value="european">1.234,56 ₽ Европейский</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Date format */}
                <div className="space-y-3">
                  <Label>Формат даты</Label>
                  <Select value={dateFormat} onValueChange={(v) => { setDateFormat(v); persistSetting('date-format', v) }}>
                    <SelectTrigger className="w-full sm:w-64">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="dd.mm.yyyy">ДД.ММ.ГГГГ</SelectItem>
                      <SelectItem value="mm.dd.yyyy">ММ/ДД/ГГГГ</SelectItem>
                      <SelectItem value="yyyy-mm-dd">ГГГГ-ММ-ДД</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* First day of week */}
                <div className="space-y-3">
                  <Label>Начало недели</Label>
                  <Select value={weekStart} onValueChange={(v) => { setWeekStart(v); persistSetting('week-start', v) }}>
                    <SelectTrigger className="w-full sm:w-64">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="monday">Понедельник</SelectItem>
                      <SelectItem value="sunday">Воскресенье</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Behavior Card */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Settings className="size-4.5 text-primary" />
                  <div>
                    <CardTitle className="text-base">Поведение</CardTitle>
                    <CardDescription>
                      Подтверждения и действия по умолчанию
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">Подтверждение удаления</p>
                    <p className="text-xs text-muted-foreground">Показывать диалог подтверждения перед удалением</p>
                  </div>
                  <Switch
                    checked={confirmDelete}
                    onCheckedChange={(v) => { setConfirmDelete(v); persistSetting('confirm-delete', String(v)) }}
                  />
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </motion.div>
      )}

      {activeSubTab === 'appearance' && (
        <motion.div
          key="appearance"
          className="space-y-6"
          variants={containerVariants}
          initial="hidden"
          animate="visible"
        >
          {/* Theme Colors Card */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Palette className="size-4.5 text-primary" />
                  <CardTitle className="text-base">Цветовая тема</CardTitle>
                </div>
                <CardDescription>
                  Выберите акцентный цвет и тему оформления
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {/* Accent color swatches */}
                <div className="space-y-2.5">
                  <p className="text-sm font-medium">Акцентный цвет</p>
                  <div className="flex flex-wrap gap-2">
                    {ACCENT_COLORS.map((color) => {
                      const isActive = activeAccentHue === color.hue
                      return (
                        <button
                          key={color.name}
                          type="button"
                          onClick={() => handleAccentColorChange(color.hue, color.chroma)}
                          className={`group relative size-9 rounded-full border-2 transition-all duration-200 hover:scale-110 ${
                            isActive
                              ? 'border-foreground scale-110 shadow-md'
                              : 'border-transparent hover:border-foreground/30'
                          }`}
                          style={{ backgroundColor: `oklch(0.527 ${color.chroma} ${color.hue})` }}
                          title={color.name}
                        >
                          {isActive && (
                            <Check className="absolute inset-0 m-auto size-4 text-white drop-shadow-sm" />
                          )}
                          <span className="sr-only">{color.name}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Light/Dark toggle */}
                <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
                  <div className="flex items-center gap-3">
                    <div className="flex size-8 items-center justify-center rounded-lg bg-muted">
                      {isDark ? (
                        <Moon className="size-4 text-muted-foreground" />
                      ) : (
                        <Sun className="size-4 text-muted-foreground" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-medium">Тема оформления</p>
                      <p className="text-xs text-muted-foreground">
                        {isDark ? 'Тёмная тема активна' : 'Светлая тема активна'}
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleThemeToggle}
                    className="gap-1.5"
                  >
                    {isDark ? (
                      <>
                        <Sun className="size-3.5" />
                        Светлая
                      </>
                    ) : (
                      <>
                        <Moon className="size-3.5" />
                        Тёмная
                      </>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Typography & Scale Card */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Type className="size-4.5 text-primary" />
                  <CardTitle className="text-base">Типографика и масштаб</CardTitle>
                </div>
                <CardDescription>
                  Настройте размер шрифта, масштаб интерфейса и семейство шрифтов
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Font Size */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <Label>Размер шрифта</Label>
                    <span className="text-sm font-medium text-muted-foreground tabular-nums">{fontSize}px</span>
                  </div>
                  <Slider
                    value={[fontSize]}
                    onValueChange={handleFontSizeChange}
                    min={12}
                    max={20}
                    step={1}
                    className="w-full"
                  />
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>12px</span>
                    <span>20px</span>
                  </div>
                </div>

                {/* UI Scale */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <Label>Масштаб интерфейса</Label>
                    <span className="text-sm font-medium text-muted-foreground tabular-nums">{uiScale}%</span>
                  </div>
                  <Slider
                    value={[uiScale]}
                    onValueChange={handleUiScaleChange}
                    min={80}
                    max={120}
                    step={5}
                    className="w-full"
                  />
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>80%</span>
                    <span>120%</span>
                  </div>
                </div>

                {/* Font Family */}
                <div className="space-y-3">
                  <Label>Семейство шрифтов</Label>
                  <Select value={fontFamily} onValueChange={handleFontFamilyChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FONT_FAMILY_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                      {customFontName && (
                        <SelectItem value="__custom__">
                          Пользовательский ({customFontName})
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>

                {/* Custom Font Upload */}
                <div className="space-y-2">
                  <Label>Пользовательский шрифт</Label>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => customFontInputRef.current?.click()}
                    >
                      <Upload className="size-3.5" />
                      Загрузить шрифт
                    </Button>
                    {customFontName && (
                      <span className="text-xs text-muted-foreground">
                        Загружен: {customFontName}
                      </span>
                    )}
                  </div>
                  <input
                    ref={customFontInputRef}
                    type="file"
                    accept=".ttf,.otf,.woff,.woff2"
                    className="hidden"
                    onChange={handleCustomFontUpload}
                  />
                  <p className="text-xs text-muted-foreground">
                    Поддерживаются файлы .ttf, .otf, .woff, .woff2 (макс. 2 МБ)
                  </p>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </motion.div>
      )}

      {activeSubTab === 'notifications' && (
        <motion.div
          key="notifications"
          className="space-y-6"
          variants={containerVariants}
          initial="hidden"
          animate="visible"
        >
          {/* Budget & Credit Notifications Card */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Bell className="size-4.5 text-primary" />
                  <div>
                    <CardTitle className="text-base">Уведомления</CardTitle>
                    <CardDescription>
                      Настройте, какие уведомления вы хотите получать
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">Уведомления о бюджете</p>
                    <p className="text-xs text-muted-foreground">Предупреждать при превышении лимита бюджета</p>
                  </div>
                  <Switch
                    checked={budgetNotifications}
                    onCheckedChange={(v) => { setBudgetNotifications(v); persistSetting('budget-notifications', String(v)) }}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">Напоминания о платежах</p>
                    <p className="text-xs text-muted-foreground">Напоминать о предстоящих платежах по кредитам</p>
                  </div>
                  <Switch
                    checked={creditReminders}
                    onCheckedChange={(v) => { setCreditReminders(v); persistSetting('credit-reminders', String(v)) }}
                  />
                </div>

                {/* Reminder days ahead */}
                <div className="space-y-3 pl-1">
                  <Label>За сколько дней напоминать</Label>
                  <Select value={reminderDays} onValueChange={(v) => { setReminderDays(v); persistSetting('reminder-days', v) }}>
                    <SelectTrigger className="w-full sm:w-48">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">1 день</SelectItem>
                      <SelectItem value="3">3 дня</SelectItem>
                      <SelectItem value="5">5 дней</SelectItem>
                      <SelectItem value="7">7 дней</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    За сколько дней до платежа отправить напоминание
                  </p>
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Sound Card */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Settings className="size-4.5 text-primary" />
                  <div>
                    <CardTitle className="text-base">Звук и сигналы</CardTitle>
                    <CardDescription>
                      Звуковые оповещения при уведомлениях
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">Звук уведомлений</p>
                    <p className="text-xs text-muted-foreground">Воспроизводить звук при получении уведомления</p>
                  </div>
                  <Switch
                    checked={notificationSound}
                    onCheckedChange={(v) => { setNotificationSound(v); persistSetting('notification-sound', String(v)) }}
                  />
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </motion.div>
      )}

      {activeSubTab === 'data' && (
        <motion.div
          key="data"
          className="space-y-6"
          variants={containerVariants}
          initial="hidden"
          animate="visible"
        >
          {/* Data Management Card */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Database className="size-4.5 text-primary" />
                  <CardTitle className="text-base">Управление данными</CardTitle>
                </div>
                <CardDescription>
                  Сброс, очистка и просмотр статистики данных
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Data stats */}
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                  <div className="flex flex-col items-center gap-1 rounded-lg border border-border/50 p-3">
                    <span className="text-2xl font-bold text-primary">{accounts.length}</span>
                    <span className="text-xs text-muted-foreground">Счета</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 rounded-lg border border-border/50 p-3">
                    <span className="text-2xl font-bold text-primary">{transactions.length}</span>
                    <span className="text-xs text-muted-foreground">Транзакции</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 rounded-lg border border-border/50 p-3">
                    <span className="text-2xl font-bold text-primary">{categories.length}</span>
                    <span className="text-xs text-muted-foreground">Категории</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 rounded-lg border border-border/50 p-3">
                    <span className="text-2xl font-bold text-primary">{budgets.length}</span>
                    <span className="text-xs text-muted-foreground">Бюджеты</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 rounded-lg border border-border/50 p-3">
                    <span className="text-2xl font-bold text-primary">{goals.length}</span>
                    <span className="text-xs text-muted-foreground">Цели</span>
                  </div>
                  <div className="flex flex-col items-center gap-1 rounded-lg border border-border/50 p-3">
                    <span className="text-2xl font-bold text-primary">{recurringTransactions.length}</span>
                    <span className="text-xs text-muted-foreground">Автоплатежи</span>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap gap-3">
                  {/* Export — доступен всем пользователям */}
                  <Button variant="outline" className="gap-1.5" onClick={handleExportJSONLocal}>
                    <FileJson className="size-3.5" />
                    Экспорт JSON
                  </Button>
                  <Button variant="outline" className="gap-1.5" onClick={handleExportCSVLocal}>
                    <FileSpreadsheet className="size-3.5" />
                    Экспорт CSV
                  </Button>

                  {/* Демо-данные */}
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="outline" className="gap-1.5">
                        <RotateCcw className="size-3.5" />
                        {isAdmin ? 'Сбросить данные' : 'Демо-данные'}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{isAdmin ? 'Сбросить данные?' : 'Загрузить демо-данные?'}</AlertDialogTitle>
                        <AlertDialogDescription>
                          {isAdmin
                            ? 'Все данные будут восстановлены до демо-значений. Текущие данные будут потеряны.'
                            : 'Ваши данные будут заменены демонстрационным набором. Текущие данные будут потеряны.'}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Отмена</AlertDialogCancel>
                        <AlertDialogAction onClick={handleResetData}>
                          {isAdmin ? 'Сбросить' : 'Загрузить'}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>

                  {/* Очистка — теперь затрагивает только данные текущего пользователя */}
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="destructive" className="gap-1.5">
                        <Trash2 className="size-3.5" />
                        {isAdmin ? 'Очистить все данные' : 'Сбросить мои данные'}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{isAdmin ? 'Очистить все данные?' : 'Сбросить мои данные?'}</AlertDialogTitle>
                        <AlertDialogDescription>
                          {isAdmin
                            ? 'Все счета, транзакции и бюджеты будут удалены. Категории по умолчанию будут сохранены. Это действие невозможно отменить.'
                            : 'Ваши счета, транзакции и бюджеты будут удалены. Категории по умолчанию будут сохранены. Это действие невозможно отменить.'}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Отмена</AlertDialogCancel>
                        <AlertDialogAction onClick={handleClearAll}>
                          Очистить
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Display Settings Placeholder for Transactions */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Eye className="size-4.5 text-primary" />
                  <div>
                    <CardTitle className="text-base">Настройки отображения</CardTitle>
                    <CardDescription>
                      Настройте вид элементов в разделе транзакций
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">Группировать по дате</p>
                    <p className="text-xs text-muted-foreground">Объединять транзакции одного дня в группу</p>
                  </div>
                  <Switch
                    checked={displaySettings.groupTransactionsByDate}
                    onCheckedChange={() => toggleDisplaySetting('groupTransactionsByDate')}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">Показывать категорию</p>
                    <p className="text-xs text-muted-foreground">Отображать категорию в строке транзакции</p>
                  </div>
                  <Switch
                    checked={displaySettings.showTransactionCategory}
                    onCheckedChange={() => toggleDisplaySetting('showTransactionCategory')}
                  />
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* ─── Резервные копии — только для администратора ─── */}
          {isAdmin && <BackupSection />}
        </motion.div>
      )}

      {activeSubTab === 'admin' && isAdmin && (
        <AdminSection />
      )}

      {activeSubTab === 'currency' && (
        <motion.div
          key="currency"
          className="space-y-6"
          variants={containerVariants}
          initial="hidden"
          animate="visible"
        >
          {/* Currency Settings Card */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <CircleDollarSign className="size-4.5 text-primary" />
                  <CardTitle className="text-base">Настройки валюты</CardTitle>
                </div>
                <CardDescription>
                  Базовая валюта и конвертер валют
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Base currency selector */}
                <div className="space-y-3">
                  <Label>Базовая валюта</Label>
                  <Select value={baseCurrency} onValueChange={setBaseCurrency}>
                    <SelectTrigger className="w-full sm:w-48">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="RUB">₽ RUB — Российский рубль</SelectItem>
                      <SelectItem value="USD">$ USD — Доллар США</SelectItem>
                      <SelectItem value="EUR">€ EUR — Евро</SelectItem>
                      <SelectItem value="CNY">¥ CNY — Китайский юань</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Валюта по умолчанию для новых счетов и транзакций
                  </p>
                </div>

                {/* Currency converter toggle */}
                <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
                  <div className="flex items-center gap-3">
                    <div className="flex size-8 items-center justify-center rounded-lg bg-muted">
                      <CircleDollarSign className="size-4 text-muted-foreground" />
                    </div>
                    <div>
                      <p className="text-sm font-medium">Включить конвертер валют</p>
                      <p className="text-xs text-muted-foreground">
                        Автоматическая конвертация в базовую валюту
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={currencyConverterEnabled}
                    onCheckedChange={setCurrencyConverterEnabled}
                  />
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </motion.div>
      )}

      {activeSubTab === 'about' && (
        <motion.div
          key="about"
          className="space-y-6"
          variants={containerVariants}
          initial="hidden"
          animate="visible"
        >
          {/* Application Info Card */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Info className="size-4.5 text-primary" />
                  <CardTitle className="text-base">О приложении</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* App info */}
                <div className="flex items-center gap-4">
                  <div className="flex size-14 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                    <Settings className="size-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold">FinFlow</h3>
                    <p className="text-sm text-muted-foreground">Персональный финансовый дашборд</p>
                    <Badge variant="secondary" className="mt-1 text-[10px]">v1.0.0</Badge>
                  </div>
                </div>

                {/* Tech info */}
                <div className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
                  <div className="rounded-lg border border-border/50 p-3">
                    <p className="font-medium text-foreground mb-0.5">Хранилище</p>
                    <p>SQLite (Prisma ORM)</p>
                  </div>
                  <div className="rounded-lg border border-border/50 p-3">
                    <p className="font-medium text-foreground mb-0.5">Фреймворк</p>
                    <p>Next.js 16 + TypeScript</p>
                  </div>
                  <div className="rounded-lg border border-border/50 p-3">
                    <p className="font-medium text-foreground mb-0.5">UI</p>
                    <p>shadcn/ui + Tailwind CSS</p>
                  </div>
                  <div className="rounded-lg border border-border/50 p-3">
                    <p className="font-medium text-foreground mb-0.5">Графики</p>
                    <p>Recharts + Framer Motion</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Budget Display Settings Placeholder */}
          <motion.div variants={cardVariants}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Eye className="size-4.5 text-primary" />
                  <div>
                    <CardTitle className="text-base">Настройки отображения</CardTitle>
                    <CardDescription>
                      Настройте вид элементов в разделе бюджетов
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">Показывать прогресс</p>
                    <p className="text-xs text-muted-foreground">Отображать полосу прогресса в карточках бюджетов</p>
                  </div>
                  <Switch
                    checked={displaySettings.showBudgetProgress}
                    onCheckedChange={() => toggleDisplaySetting('showBudgetProgress')}
                  />
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </motion.div>
      )}

      {/* ─────────── Dialogs ─────────── */}
      <EditCategoryDialog
        category={editingCategory}
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
      />

      <DeleteCategoryDialog
        category={deletingCategory}
        categories={categories}
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
      />

      <CategoryManagementModal
        open={categoryModalOpen}
        onOpenChange={setCategoryModalOpen}
        categories={categories}
        transactions={transactions}
        onEdit={(cat) => {
          setCategoryModalOpen(false)
          setTimeout(() => handleEditCategory(cat), 150)
        }}
        onDelete={(cat) => {
          setCategoryModalOpen(false)
          setTimeout(() => handleDeleteCategory(cat), 150)
        }}
      />
    </motion.div>
  )
}
