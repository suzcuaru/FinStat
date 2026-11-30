'use client'

import React, { useEffect, useState } from 'react'
import {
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
  Tag,
  type LucideProps,
} from 'lucide-react'

/* ------------------------------------------------------------------ */
/*  Icon name → Lucide component map                                    */
/* ------------------------------------------------------------------ */
const ICON_MAP: Record<string, React.ComponentType<LucideProps>> = {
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
}

/** All built-in icon names (useful for selectors) */
export const ICON_OPTIONS = Object.keys(ICON_MAP)

/* ------------------------------------------------------------------ */
/*  Custom icon helpers (localStorage based)                            */
/* ------------------------------------------------------------------ */
const CUSTOM_ICONS_KEY = 'finflow-custom-icons'

type CustomIconMap = Record<string, string> // iconId → svgData (raw SVG string)

function getCustomIcons(): CustomIconMap {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(CUSTOM_ICONS_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export function saveCustomIcon(iconId: string, svgData: string) {
  const map = getCustomIcons()
  map[iconId] = svgData
  localStorage.setItem(CUSTOM_ICONS_KEY, JSON.stringify(map))
  // Notify other components
  window.dispatchEvent(new CustomEvent('finflow-custom-icons-changed'))
}

export function getCustomIconSvg(iconId: string): string | null {
  const map = getCustomIcons()
  return map[iconId] ?? null
}

/* ------------------------------------------------------------------ */
/*  Validation helpers                                                  */
/* ------------------------------------------------------------------ */
export function validateSvgInput(input: string): { valid: boolean; error?: string } {
  const trimmed = input.trim()
  if (!trimmed) return { valid: false, error: 'Введите SVG код или URL' }

  // Check if it's a URL
  if (trimmed.startsWith('http')) {
    if (!trimmed.endsWith('.svg')) {
      return { valid: false, error: 'URL должен заканчиваться на .svg' }
    }
    return { valid: true }
  }

  // Check if it's SVG code
  if (!trimmed.startsWith('<svg')) {
    return { valid: false, error: 'SVG код должен начинаться с <svg' }
  }
  if (!trimmed.endsWith('</svg>')) {
    return { valid: false, error: 'SVG код должен заканчиваться на </svg>' }
  }

  return { valid: true }
}

/* ------------------------------------------------------------------ */
/*  CustomSvgIcon – renders inline SVG from localStorage                */
/* ------------------------------------------------------------------ */
function CustomSvgIcon({
  iconId,
  ...props
}: { iconId: string } & LucideProps) {
  // Use a counter to force re-render when custom icons change
  const [, setRefresh] = useState(0)

  useEffect(() => {
    const handler = () => setRefresh((v) => v + 1)
    window.addEventListener('finflow-custom-icons-changed', handler)
    return () => window.removeEventListener('finflow-custom-icons-changed', handler)
  }, [])

  // Read directly from localStorage on each render (synchronous)
  const svgData = getCustomIconSvg(iconId)

  if (!svgData) {
    return <Tag {...props} />
  }

  return (
    <svg
      {...props}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      dangerouslySetInnerHTML={{ __html: extractSvgInner(svgData) }}
    />
  )
}

/** Extract the inner content of an SVG (between <svg> and </svg> tags) */
function extractSvgInner(svgString: string): string {
  // Try to extract content between the opening <svg ...> and closing </svg>
  const match = svgString.match(/<svg[^>]*>([\s\S]*)<\/svg>/)
  if (match) return match[1].trim()
  return svgString
}

/* ------------------------------------------------------------------ */
/*  CategoryIcon component                                              */
/* ------------------------------------------------------------------ */
export interface CategoryIconProps extends LucideProps {
  /** The icon name string (e.g. 'ShoppingCart', 'Car', 'custom:abc123') */
  name: string
}

/**
 * Renders a Lucide icon by name, or a custom SVG icon for `custom:` prefixed names.
 * Falls back to a generic `Tag` icon if the name is not recognized.
 */
export function CategoryIcon({ name, ...props }: CategoryIconProps) {
  // Custom icon
  if (name.startsWith('custom:')) {
    const iconId = name.slice(7) // strip "custom:" prefix
    return <CustomSvgIcon iconId={iconId} {...props} />
  }

  // Built-in Lucide icon
  const IconComponent = ICON_MAP[name]
  if (IconComponent) {
    return <IconComponent {...props} />
  }

  // Fallback
  return <Tag {...props} />
}

export default CategoryIcon
