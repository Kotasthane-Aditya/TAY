// "Who is this task for?": only me, only others, or me and others. The choice is not stored: it is simply whether the writer is
// one of the assignees, so it always agrees with who will really see the task.

export type AudienceMode = 'me' | 'others' | 'me_and_others'

export function modeOf(assigneeIds: string[], meId: string): AudienceMode {
  if (!assigneeIds.includes(meId)) return 'others'
  return assigneeIds.length > 1 ? 'me_and_others' : 'me'
}

/** The assignees after choosing a mode: the other people are kept, except for "only me". */
export function applyMode(assigneeIds: string[], mode: AudienceMode, meId: string): string[] {
  const others = assigneeIds.filter((id) => id !== meId)
  if (mode === 'me') return [meId]
  return mode === 'others' ? others : [meId, ...others]
}

/** Other people were asked for but nobody is chosen yet. */
export const lacksPeople = (assigneeIds: string[], mode: AudienceMode, meId: string) => mode !== 'me' && !assigneeIds.some((id) => id !== meId)

export const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))
