import { PublicHero } from './common'
import { DOCS } from './content'

export default function AboutPage() {
  const { title, subtitle, Component } = DOCS.about
  return (
    <>
      <PublicHero title={title} subtitle={subtitle} />
      <Component />
    </>
  )
}
