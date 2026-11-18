import { PublicHero } from './common'
import { DOCS } from './content'

export default function ContactPage() {
  const { title, subtitle, Component } = DOCS.contact
  return (
    <>
      <PublicHero title={title} subtitle={subtitle} />
      <Component />
    </>
  )
}
