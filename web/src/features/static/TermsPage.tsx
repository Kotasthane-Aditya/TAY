import { PublicHero } from './common'
import { DOCS } from './content'

export default function TermsPage() {
  const { title, subtitle, Component } = DOCS.terms
  return (
    <>
      <PublicHero title={title} subtitle={subtitle} />
      <Component />
    </>
  )
}
