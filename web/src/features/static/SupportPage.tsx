import { PublicHero } from './common'
import { DOCS } from './content'

export default function SupportPage() {
  const { title, subtitle, Component } = DOCS.support
  return (
    <>
      <PublicHero title={title} subtitle={subtitle} />
      <Component />
    </>
  )
}
