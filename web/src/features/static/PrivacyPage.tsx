import { PublicHero } from './common'
import { DOCS } from './content'

export default function PrivacyPage() {
  const { title, subtitle, Component } = DOCS.privacy
  return (
    <>
      <PublicHero title={title} subtitle={subtitle} />
      <Component />
    </>
  )
}
