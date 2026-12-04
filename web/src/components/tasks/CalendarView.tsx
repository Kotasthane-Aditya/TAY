import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, isToday, startOfMonth, startOfWeek } from 'date-fns'
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import type { Priority, Task } from '@/types/models'
import { Button, Card, EmptyState } from '@/components/ui/primitives'
import { cn, fmtDate, fmtPattern } from '@/lib/format'
import { useAuthStore } from '@/store/authStore'
import { taskCommands } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { TaskCard } from './TaskBits'
import { canManageTask } from './taskActions'
import { useT } from '@/i18n'

const CHIP: Record<Priority, string> = {
  high: 'bg-danger-soft text-danger border-danger/30',
  medium: 'bg-warning-soft text-warning border-warning/30',
  low: 'bg-info-soft text-info border-info/30',
}
const MAX_CHIPS = 3
const dayKey = (d: Date) => format(d, 'yyyy-MM-dd')

/** Visible range for a month grid (Mon–Sun weeks). Use for dueFrom/dueTo. */
export function calendarRange(month: Date) {
  return { from: startOfWeek(startOfMonth(month), { weekStartsOn: 1 }), to: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }) }
}

export function CalendarView({ tasks, month, onMonthChange }: { tasks: Task[]; month: Date; onMonthChange: (d: Date) => void }) {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  const [selected, setSelected] = useState<Date>()
  const [dragId, setDragId] = useState<string>()
  const [overKey, setOverKey] = useState<string>()

  const days = useMemo(() => {
    const { from, to } = calendarRange(month)
    return eachDayOfInterval({ start: from, end: to })
  }, [month])
  const byDay = useMemo(() => {
    const m = new Map<string, Task[]>()
    for (const task of tasks) {
      if (!task.dueAt) continue
      const k = dayKey(new Date(task.dueAt))
      m.set(k, [...(m.get(k) ?? []), task])
    }
    for (const list of m.values()) list.sort((a, b) => a.dueAt!.localeCompare(b.dueAt!))
    return m
  }, [tasks])

  async function reschedule(taskId: string, day: Date) {
    const task = tasks.find((x) => x.id === taskId)
    if (!task?.dueAt || isSameDay(new Date(task.dueAt), day)) return
    if (!canManageTask(user, task)) {
      toast({ kind: 'warning', title: t('Ask your manager — request an extension'), body: t('Only the task owner can move this deadline. Open the task to request more time.') })
      return
    }
    const old = new Date(task.dueAt)
    const next = new Date(day)
    next.setHours(old.getHours(), old.getMinutes(), 0, 0)
    try {
      const res = await taskCommands.update(task, { dueAt: next.toISOString(), changeReason: t('Rescheduled from calendar') })
      const title = t('Moved to {date}', { date: fmtDate(next.toISOString(), true) })
      toast(res.queued ? { kind: 'warning', title: t('Saved offline'), body: title } : { kind: 'success', title })
    } catch (e) {
      toast({ kind: 'error', title: t('Could not reschedule'), body: (e as Error).message })
    }
  }

  const selectedTasks = selected ? (byDay.get(dayKey(selected)) ?? []) : []
  const monthDays = days.filter((d) => isSameMonth(d, month) && byDay.has(dayKey(d)))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-fg" aria-live="polite">
          {fmtPattern(month, 'MMMM yyyy', { month: 'long', year: 'numeric' })}
        </h2>
        <div className="flex items-center gap-1">
          <Button variant="secondary" size="icon" aria-label={t('Previous month')} onClick={() => onMonthChange(addMonths(month, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onMonthChange(new Date())}>
            {t('Today')}</Button>
          <Button variant="secondary" size="icon" aria-label={t('Next month')} onClick={() => onMonthChange(addMonths(month, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Desktop month grid */}
      <div className="hidden gap-4 sm:flex">
        <div className="min-w-0 flex-1 overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface">
          <div className="grid grid-cols-7 border-b border-border bg-surface-2 text-center text-xs font-medium text-subtle">
            {days.slice(0, 7).map((d) => (
              <div key={dayKey(d)} className="py-2">
                {fmtPattern(d, 'EEE', { weekday: 'short' })}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d, i) => {
              const k = dayKey(d)
              const list = byDay.get(k) ?? []
              const inMonth = isSameMonth(d, month)
              const isSel = selected && isSameDay(d, selected)
              return (
                <div
                  key={k}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setOverKey(k)
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverKey(undefined)
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    setOverKey(undefined)
                    const id = e.dataTransfer.getData('text/plain') || dragId
                    setDragId(undefined)
                    if (id) void reschedule(id, d)
                  }}
                  onClick={() => setSelected(d)}
                  className={cn(
                    'flex min-h-28 cursor-pointer flex-col gap-1 border-border p-1.5 transition-colors',
                    i % 7 !== 6 && 'border-r',
                    i < days.length - 7 && 'border-b',
                    !inMonth && 'bg-surface-2/60',
                    isSel && 'bg-brand-soft',
                    overKey === k && 'ring-2 ring-brand ring-inset',
                  )}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      setSelected(d)
                    }}
                    aria-label={t('{date}, {count, plural, one {# task} other {# tasks}}', { date: fmtPattern(d, 'EEEE d MMMM', { weekday: 'long', day: 'numeric', month: 'long' }), count: list.length })}
                    aria-pressed={!!isSel}
                    className={cn(
                      'flex h-6 w-6 items-center justify-center self-end rounded-full text-xs font-medium',
                      isToday(d) ? 'bg-brand text-brand-fg' : inMonth ? 'text-fg hover:bg-surface-2' : 'text-subtle',
                    )}
                  >
                    {format(d, 'd')}
                  </button>
                  {list.slice(0, MAX_CHIPS).map((tk) => (
                    <Link
                      key={tk.id}
                      to={`/app/tasks/${tk.id}`}
                      draggable
                      onClick={(e) => e.stopPropagation()}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', tk.id)
                        e.dataTransfer.effectAllowed = 'move'
                        setDragId(tk.id)
                      }}
                      onDragEnd={() => setDragId(undefined)}
                      title={t('{title} — {time}', { title: tk.title, time: fmtPattern(new Date(tk.dueAt!), 'h:mm a', { hour: 'numeric', minute: '2-digit' }) })}
                      className={cn('truncate rounded border px-1.5 py-0.5 text-[11px] font-medium', CHIP[tk.priority], tk.status === 'completed' && 'line-through opacity-60', dragId === tk.id && 'opacity-40')}
                    >
                      {tk.title}
                    </Link>
                  ))}
                  {list.length > MAX_CHIPS && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelected(d)
                      }}
                      className="text-left text-[11px] font-medium text-brand hover:underline"
                    >
                      {t('+{count} more', { count: list.length - MAX_CHIPS })}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {selected && (
          <aside className="w-72 shrink-0" aria-label={t('Tasks on {value}', { value: fmtPattern(selected, 'd MMMM', { day: 'numeric', month: 'long' }) })}>
            <Card className="p-3">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-fg">{fmtPattern(selected, 'EEEE, d MMM', { weekday: 'long', day: 'numeric', month: 'short' })}</h3>
                <button onClick={() => setSelected(undefined)} className="rounded p-1 text-subtle hover:bg-surface-2 hover:text-fg" aria-label={t('Close day panel')}>
                  <X className="h-4 w-4" />
                </button>
              </div>
              {selectedTasks.length ? (
                <ul className="space-y-2">
                  {selectedTasks.map((tk) => (
                    <li key={tk.id}>
                      <TaskCard task={tk} compact />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-6 text-center text-sm text-subtle">{t('Nothing due this day.')}</p>
              )}
            </Card>
          </aside>
        )}
      </div>

      {/* Mobile agenda */}
      <div className="sm:hidden">
        {monthDays.length ? (
          <ol className="space-y-4">
            {monthDays.map((d) => (
              <li key={dayKey(d)}>
                <h3 className={cn('mb-1.5 text-xs font-semibold tracking-wide uppercase', isToday(d) ? 'text-brand' : 'text-subtle')}>{isToday(d) ? t('Today · {date}', { date: fmtPattern(d, 'EEEE d MMM', { weekday: 'long', day: 'numeric', month: 'short' }) }) : fmtPattern(d, 'EEEE d MMM', { weekday: 'long', day: 'numeric', month: 'short' })}</h3>
                <ul className="space-y-2">
                  {byDay.get(dayKey(d))!.map((tk) => (
                    <li key={tk.id}>
                      <TaskCard task={tk} compact />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState icon={<CalendarDays className="h-5 w-5" />} title={t('Nothing due this month')} body={t('Tasks with a deadline in this month will appear here.')} />
        )}
      </div>
      <p className="hidden text-xs text-subtle sm:block">{t('Tip: drag a task to another day to reschedule it (the time of day is kept).')}</p>
    </div>
  )
}
