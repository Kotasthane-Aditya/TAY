import type { EntryCategory, EntryType } from '@/types/models'
import { cn } from '@/lib/format'
import { categoryMeta } from './categoryMeta'

/** Round tinted icon for a category. Decorative; pair it with the category label in text. */
export function CategoryIcon({ category, type = 'expense', size = 36, className }: { category: EntryCategory; type?: EntryType; size?: number; className?: string }) {
  const meta = categoryMeta(type, category)
  const Icon = meta.icon
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full', className)}
      style={{ width: size, height: size, color: meta.color, background: `color-mix(in oklab, ${meta.color} 14%, transparent)` }}
    >
      <Icon style={{ width: size * 0.5, height: size * 0.5 }} />
    </span>
  )
}
