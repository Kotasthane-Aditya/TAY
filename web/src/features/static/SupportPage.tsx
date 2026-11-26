import { PublicHero } from './common'
import { DOCS } from './content'
import { useT } from '@/i18n'

export default function SupportPage() {
  const { t } = useT()
  const { title, subtitle, Component } = DOCS.support
  return (
    <>
      <PublicHero title={t(title)} subtitle={t(subtitle)} />
      <Component />
    </>
  )
}
