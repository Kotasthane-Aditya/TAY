import { PublicHero } from './common'
import { DOCS } from './content'
import { useT } from '@/i18n'

export default function TermsPage() {
  const { t } = useT()
  const { title, subtitle, Component } = DOCS.terms
  return (
    <>
      <PublicHero title={t(title)} subtitle={t(subtitle)} />
      <Component />
    </>
  )
}
