import { useSearchParams } from 'react-router'
import { PageHeader, Tabs } from '@/components/ui/primitives'
import { env } from '@/config/env'
import { AboutTab, NotificationsTab, PreferencesTab, ProfileTab, SecurityTab } from './tabs'
import { CategoriesTab } from './CategoriesTab'
import { IntegrationsTab } from './IntegrationsTab'
import { DeveloperTab } from './DeveloperTab'
import { useT, tx } from '@/i18n'

const ALL_TABS = [
  { value: 'profile', label: tx('Profile') },
  { value: 'preferences', label: tx('Preferences') },
  { value: 'notifications', label: tx('Notifications') },
  { value: 'categories', label: tx('Categories') },
  { value: 'integrations', label: tx('Integrations') },
  { value: 'security', label: tx('Security') },
  { value: 'about', label: tx('About') },
  { value: 'developer', label: tx('Developer tools') },
] as const

type TabKey = (typeof ALL_TABS)[number]['value']

export default function SettingsPage() {
  const { t } = useT()
  const [params, setParams] = useSearchParams()
  const tabs = ALL_TABS.filter((x) => x.value !== 'developer' || env.useMock).map((x) => ({ value: x.value, label: t(x.label) }))
  const requested = params.get('tab') as TabKey | null
  const tab: TabKey = requested && tabs.some((x) => x.value === requested) ? requested : 'profile'

  const select = (v: TabKey) => {
    const next = new URLSearchParams(params)
    next.set('tab', v)
    setParams(next, { replace: true })
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t('Settings')} subtitle={t('Manage your profile, preferences and how tay.co.in works for you.')} />
      <Tabs value={tab} onChange={select} tabs={tabs} />
      <div role="tabpanel" aria-label={tabs.find((x) => x.value === tab)?.label} className="pt-6">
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
