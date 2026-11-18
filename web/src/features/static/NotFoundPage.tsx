import { homePathFor, useAuthStore } from '@/store/authStore'
import { NotFoundContent } from './content'

export default function NotFoundPage() {
  const user = useAuthStore((s) => s.user)
  return <NotFoundContent homeTo={homePathFor(user)} homeLabel="Back to dashboard" />
}
