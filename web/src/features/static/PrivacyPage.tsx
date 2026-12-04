import { PublicHero } from './common'
import { DOCS } from './content'
import { useT } from '@/i18n'

export default function PrivacyPage() {
  const { t } = useT()
  const { title, subtitle, Component } = DOCS.privacy
  return (
    <>
      <PublicHero title={t(title)} subtitle={t(subtitle)} />
      <Component />
    </>
  )
}
