import { useEffect, useMemo, useRef, useState } from 'react'
import { addDays, eachDayOfInterval, endOfMonth, format, isSameDay, startOfDay, startOfMonth, subDays } from 'date-fns'
import { CalendarDays, CalendarOff } from 'lucide-react'
import type { Task } from '@/types/models'
import { Button, EmptyState } from '@/components/ui/primitives'
import { cn, fmtDate, fmtPattern } from '@/lib/format'
import { useAuthStore } from '@/store/authStore'
import { taskCommands } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { TaskCard } from './TaskBits'
import { canManageTask } from './taskActions'
import { useT } from '@/i18n'

const dayKey = (d: Date) => format(d, 'yyyy-MM-dd')

/** Visible query range for calendar tasks (includes prior 30 days so incomplete/overdue tasks carry forward). */
export function calendarRange(month: Date) {
  return { from: subDays(startOfMonth(month), 30), to: addDays(endOfMonth(month), 7) }
}

/**
 * Tasks shown for [selectedDay]:
 * - Past day (< today): tasks due on that day (or completed on that day if undated).
 * - Today (== today): tasks due today + incomplete/overdue tasks from earlier days.
 * - Future day (> today): only tasks due on that day.
 * Completed tasks from previous days never carry forward into today or future days.
 */
export function tasksForCalendarDay(tasks: Task[], selectedDay: Date, today: Date = new Date()): Task[] {
  const selKey = dayKey(startOfDay(selectedDay))
  const todayKey = dayKey(startOfDay(today))

  return tasks
    .filter((task) => {
      const dueKey = task.dueAt ? dayKey(new Date(task.dueAt)) : undefined
      const completedKey = task.completedAt ? dayKey(new Date(task.completedAt)) : undefined
      const done = task.status === 'completed'

      if (selKey < todayKey) {
        return dueKey === selKey || (!dueKey && completedKey === selKey)
      }
      if (selKey === todayKey) {
        return dueKey === selKey || (dueKey != null && dueKey < todayKey && !done) || (!dueKey && !done)
      }
      return dueKey === selKey
    })
    .sort((a, b) => {
      const aKey = a.dueAt ?? a.createdAt ?? ''
      const bKey = b.dueAt ?? b.createdAt ?? ''
      const cmp = bKey.localeCompare(aKey)
      if (cmp !== 0) return cmp
      return (b.createdAt ?? '').localeCompare(a.createdAt ?? '')
    })
}

export function CalendarView({ tasks, month, onMonthChange }: { tasks: Task[]; month: Date; onMonthChange: (d: Date) => void }) {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  const today = useMemo(() => startOfDay(new Date()), [])
  const [selected, setSelected] = useState<Date>(() => today)
  const [showCalendar, setShowCalendar] = useState(true)
  const [dragId, setDragId] = useState<string>()
  const [overKey, setOverKey] = useState<string>()
  const stripRef = useRef<HTMLDivElement>(null)
  const selectedPillRef = useRef<HTMLButtonElement>(null)

  // Show a rich scrollable range covering the active month (plus padding days around it).
  const days = useMemo(() => {
    const start = subDays(startOfMonth(month), 7)
    const end = addDays(endOfMonth(month), 7)
    return eachDayOfInterval({ start, end })
  }, [month])

  useEffect(() => {
    selectedPillRef.current?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  }, [selected, month])

  const dayHasTasks = useMemo(() => {
    const set = new Set<string>()
    for (const d of days) {
      if (tasksForCalendarDay(tasks, d, today).length > 0) set.add(dayKey(d))
    }
    return set
  }, [tasks, days, today])

  const selectedTasks = useMemo(() => tasksForCalendarDay(tasks, selected, today), [tasks, selected, today])

  function selectDay(d: Date) {
    const clean = startOfDay(d)
    setSelected(clean)
    if (clean.getMonth() !== month.getMonth() || clean.getFullYear() !== month.getFullYear()) {
      onMonthChange(startOfMonth(clean))
    }
  }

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

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <div className="grid grid-cols-3 items-center">
          <div />
          <p className="text-center text-xs font-medium text-muted">
            {showCalendar ? fmtPattern(month, 'MMMM yyyy', { month: 'long', year: 'numeric' }) : ''}
          </p>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={showCalendar ? <CalendarDays className="h-4 w-4" aria-hidden /> : <CalendarOff className="h-4 w-4" aria-hidden />}
              onClick={() => setShowCalendar((v) => !v)}
            >
              {showCalendar ? t('Hide calendar') : t('Show calendar')}
            </Button>
          </div>
        </div>
        {/* Horizontal scrollable date strip */}
        {showCalendar && (
        <div className="rounded-[var(--radius-card)] border border-border bg-surface p-3 shadow-[var(--shadow-card)]">
        <div
          ref={stripRef}
          className="scroll-thin flex items-center gap-2.5 overflow-x-auto px-1 py-2"
          role="listbox"
          aria-label={t('Select date')}
        >
          {days.map((d) => {
            const k = dayKey(d)
            const isSel = isSameDay(d, selected)
            const isCurToday = isSameDay(d, today)
            const hasTasks = dayHasTasks.has(k)
            const isOver = overKey === k

            return (
              <button
                key={k}
                ref={isSel ? selectedPillRef : undefined}
                type="button"
                role="option"
                aria-selected={isSel}
                onClick={() => selectDay(d)}
                onDragOver={(e) => {
                  e.preventDefault()
                  setOverKey(k)
                }}
                onDragLeave={() => setOverKey(undefined)}
                onDrop={(e) => {
                  e.preventDefault()
                  setOverKey(undefined)
                  const id = e.dataTransfer.getData('text/plain') || dragId
                  setDragId(undefined)
                  if (id) void reschedule(id, d)
                }}
                className={cn(
                  'group flex min-w-[58px] shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-3xl border px-3 py-3 transition-all focus:ring-2 focus:ring-brand-soft focus:outline-none',
                  isSel
                    ? '-translate-y-1 border-brand bg-brand text-brand-fg shadow-md'
                    : isCurToday
                      ? 'border-brand/50 bg-brand-soft/40 text-fg hover:-translate-y-0.5'
                      : 'border-border bg-surface-2 text-fg hover:-translate-y-0.5 hover:border-brand/40',
                  isOver && 'ring-2 ring-brand',
                )}
              >
                <span className={cn('text-base font-bold leading-none', isSel ? 'text-brand-fg' : 'text-fg')}>
                  {format(d, 'd')}
                </span>
                <span className={cn('text-xs font-medium', isSel ? 'text-brand-fg/85' : 'text-muted')}>
                  {fmtPattern(d, 'EEE', { weekday: 'short' })}
                </span>
                <span
                  className={cn(
                    'mt-0.5 h-1.5 w-1.5 rounded-full transition-opacity',
                    hasTasks ? (isSel ? 'bg-brand-fg' : 'bg-brand') : 'opacity-0',
                  )}
                  aria-hidden
                />
              </button>
            )
          })}
        </div>
        </div>
        )}
      </div>

      {/* Timeline list for selected day */}
      {selectedTasks.length === 0 ? (
        <EmptyState
          icon={<CalendarDays className="h-5 w-5" />}
          title={t('Nothing due on this day')}
          body={t('Tasks scheduled for this date or carried forward will appear here.')}
        />
      ) : (
        <div className="space-y-2.5">
          {selectedTasks.map((task) => (
            <div
              key={task.id}
              onDragEnd={() => {
                setDragId(undefined)
                setOverKey(undefined)
              }}
            >
              <TaskCard
                task={task}
                draggable={!!task.dueAt}
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', task.id)
                  setDragId(task.id)
                }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
