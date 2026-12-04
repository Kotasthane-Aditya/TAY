import { Link, Outlet } from 'react-router'
import { BrainCircuit, CalendarClock, Mic, WifiOff } from 'lucide-react'
import { cn } from '@/lib/format'
import { TayLogo } from '@/components/brand/TayLogo'
import { useT, tx } from '@/i18n'

const POINTS = [
  { icon: Mic, title: tx('Speak your tasks'), body: tx('Dictate naturally in your language — the assistant finds the action, deadline and follow-up.') },
  { icon: BrainCircuit, title: tx('You stay in control'), body: tx('Every AI suggestion is reviewed and confirmed before it is saved.') },
  { icon: CalendarClock, title: tx('Nothing slips'), body: tx('Follow-ups, reminders and carry-forward keep pending work visible.') },
  { icon: WifiOff, title: tx('Works offline'), body: tx('Capture tasks anywhere; they sync when you are back online.') },
]

export function AuthLayout({ wide }: { wide?: boolean }) {
  const { t } = useT()
  return (
    <div className="flex min-h-screen">
      <aside className="relative hidden w-[44%] max-w-xl flex-col justify-between overflow-hidden bg-brand p-10 text-brand-fg lg:flex">
        <div className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full bg-white/10" aria-hidden />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-black/10" aria-hidden />
        <Link to="/" className="relative flex w-fit items-center" aria-label={t('tay.co.in home')}>
          <TayLogo size="lg" tone="inverse" />
        </Link>
        <div className="relative space-y-6">
          <h2 className="text-3xl leading-tight font-semibold">{t('Capture tasks the way you talk. Let AI handle the follow-through.')}</h2>
          <ul className="space-y-4">
            {POINTS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-3">
                <span className="mt-0.5 rounded-lg bg-white/15 p-2">
                  <Icon className="h-4 w-4" />
                </span>
                <span>
                  <span className="block font-medium">{t(title)}</span>
                  <span className="block text-sm opacity-80">{t(body)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <nav className="relative flex gap-4 text-sm opacity-80">
          <Link to="/about">{t('About')}</Link>
          <Link to="/contact">{t('Contact')}</Link>
          <Link to="/terms">{t('Terms')}</Link>
          <Link to="/privacy">{t('Privacy')}</Link>
          <Link to="/support">{t('Support')}</Link>
        </nav>
      </aside>
      <main className="flex flex-1 flex-col items-center justify-center bg-bg px-4 py-10 sm:px-8">
        <div className={cn('w-full', wide ? 'max-w-2xl' : 'max-w-md')}>
          <Link to="/" className="mb-8 flex w-fit lg:hidden" aria-label={t('tay.co.in home')}>
            <TayLogo size="md" />
          </Link>
          <Outlet />
        </div>
        <nav className="mt-10 flex gap-4 text-xs text-subtle lg:hidden">
          <Link to="/about">{t('About')}</Link>
          <Link to="/contact">{t('Contact')}</Link>
          <Link to="/terms">{t('Terms')}</Link>
          <Link to="/privacy">{t('Privacy')}</Link>
          <Link to="/support">{t('Support')}</Link>
        </nav>
      </main>
    </div>
  )
}
