import { dashboardPathFor, useAuthStore } from '@/store/authStore'
import { NotFoundContent } from './content'
import { useT } from '@/i18n'

export default function NotFoundPage() {
  const { t } = useT()
  const user = useAuthStore((s) => s.user)
  return <NotFoundContent homeTo={dashboardPathFor(user)} homeLabel={t('Back to dashboard')} />
}
