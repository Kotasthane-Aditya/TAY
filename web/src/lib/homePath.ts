import type { User } from '../types/models.ts'

export function homePathFor(user?: User) {
  if (!user) return '/login'
  if (!user.onboarded) return '/onboarding'
  return '/app/tasks'
}
