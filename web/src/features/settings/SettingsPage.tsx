import { useSearchParams } from 'react-router'
import { PageHeader, Tabs } from '@/components/ui/primitives'
import { env } from '@/config/env'
import { AboutTab, NotificationsTab, PreferencesTab, ProfileTab, SecurityTab } from './tabs'
import { CategoriesTab } from './CategoriesTab'
import { IntegrationsTab } from './IntegrationsTab'
import { DeveloperTab } from './DeveloperTab'

const ALL_TABS = [
  { value: 'profile', label: 'Profile' },
  { value: 'preferences', label: 'Preferences' },
  { value: 'notifications', label: 'Notifications' },
  { value: 'categories', label: 'Categories' },
  { value: 'integrations', label: 'Integrations' },
  { value: 'security', label: 'Security' },
  { value: 'about', label: 'About' },
  { value: 'developer', label: 'Developer tools' },
] as const

type TabKey = (typeof ALL_TABS)[number]['value']

export default function SettingsPage() {
  const [params, setParams] = useSearchParams()
  const tabs = ALL_TABS.filter((t) => t.value !== 'developer' || env.useMock).map((t) => ({ ...t }))
  const requested = params.get('tab') as TabKey | null
  const tab: TabKey = requested && tabs.some((t) => t.value === requested) ? requested : 'profile'

  const select = (v: TabKey) => {
    const next = new URLSearchParams(params)
    next.set('tab', v)
    setParams(next, { replace: true })
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Settings" subtitle="Manage your profile, preferences and how tay.co.in works for you." />
      <Tabs value={tab} onChange={select} tabs={tabs} />
      <div role="tabpanel" aria-label={tabs.find((t) => t.value === tab)?.label} className="pt-6">
        {tab === 'profile' && <ProfileTab />}
        {tab === 'preferences' && <PreferencesTab />}
        {tab === 'notifications' && <NotificationsTab />}
        {tab === 'categories' && <CategoriesTab />}
        {tab === 'integrations' && <IntegrationsTab />}
        {tab === 'security' && <SecurityTab />}
        {tab === 'about' && <AboutTab />}
        {tab === 'developer' && env.useMock && <DeveloperTab />}
      </div>
    </div>
  )
}
