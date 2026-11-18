// Small helpers shared by the task list / board / calendar / detail screens.
import { CloudOff } from 'lucide-react'
import type { ExtensionStatus, Task, TaskStatus, User } from '@/types/models'
import { Badge } from '@/components/ui/primitives'
import { STATUS_LABEL } from '@/lib/format'
import { hasPermission } from '@/store/authStore'
import { taskCommands } from '@/store/taskStore'
import { toast } from '@/store/uiStore'

/** Moves a task to a new status. Completing goes through the complete command. Returns success. */
export async function changeTaskStatus(task: Task, status: TaskStatus): Promise<boolean> {
  if (status === task.status) return true
  if (status === 'overdue') {
    toast({ kind: 'info', title: 'Overdue is set automatically', body: 'Tasks become overdue when their deadline passes.' })
    return false
  }
  try {
    const res = status === 'completed' ? await taskCommands.complete(task, {}) : await taskCommands.setStatus(task, status)
    const title = status === 'completed' ? 'Task marked complete' : `Moved to ${STATUS_LABEL[status]}`
    toast(res.queued ? { kind: 'warning', title: 'Saved offline', body: `${title} — will sync when you reconnect.` } : { kind: 'success', title })
    return true
  } catch (e) {
    toast({ kind: 'error', title: 'Could not update task', body: (e as Error).message })
    return false
  }
}

/** Owner or task.assign holder: may edit all fields (deadline included). */
export function canManageTask(user: User | undefined, task: Task) {
  if (!user) return false
  return task.createdBy === user.id || hasPermission(user, 'task.assign')
}

export function OfflineBadge({ show = true }: { show?: boolean }) {
  if (!show) return null
  return (
    <Badge tone="warning">
      <CloudOff className="h-3 w-3" aria-hidden />
      Showing saved data (offline)
    </Badge>
  )
}

const EXT_TONE = { pending: 'warning', approved: 'success', rejected: 'danger' } as const
const EXT_LABEL = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' } as const

export function ExtensionStatusBadge({ status }: { status: ExtensionStatus }) {
  return <Badge tone={EXT_TONE[status]}>{EXT_LABEL[status]}</Badge>
}

export const STATUS_OPTIONS: { value: TaskStatus; label: string }[] = [
  { value: 'pending', label: STATUS_LABEL.pending },
  { value: 'in_progress', label: STATUS_LABEL.in_progress },
  { value: 'completed', label: STATUS_LABEL.completed },
  { value: 'overdue', label: STATUS_LABEL.overdue },
]
