import { useMemo, useState } from 'react'
import { Check, Languages, Search } from 'lucide-react'
import { Badge, Button, Card, CardHeader, Input } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/Modal'
import { cn } from '@/lib/format'
import { LANGUAGES, languageOf, setLanguage, useT, type Language } from '@/i18n'
import { toast } from '@/store/uiStore'

/** Interface-language preference. Independent of the voice assistant's language settings (see Voice input below). */
export function LanguagePreferenceCard() {
  const { t, language } = useT()
  const [open, setOpen] = useState(false)
  const current = languageOf(language)

  return (
    <>
      <Card>
        <CardHeader title={t('Language preference')} subtitle={t('Choose the language of menus, buttons and messages across the app. Your tasks and other content are not translated.')} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-soft text-brand-strong" aria-hidden>
              <Languages className="h-5 w-5" />
            </span>
            <div>
              <p className="text-xs text-subtle">{t('Current language')}</p>
              <p className="text-base font-semibold text-fg" lang={current.code} dir={current.rtl ? 'rtl' : 'ltr'}>
                {current.native}
              </p>
              <p className="text-xs text-muted">{current.english}</p>
            </div>
          </div>
          <Button variant="secondary" onClick={() => setOpen(true)} aria-haspopup="dialog">
            {t('Change language')}
          </Button>
        </div>
      </Card>
      <LanguagePickerModal open={open} onClose={() => setOpen(false)} />
    </>
  )
}

function LanguagePickerModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, language } = useT()
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const list = useMemo(() => LANGUAGES.filter((l) => !q || l.native.toLowerCase().includes(q) || l.english.toLowerCase().includes(q) || l.code === q), [q])

  const choose = async (l: Language) => {
    if (l.code !== language) {
      await setLanguage(l.code)
      toast({ kind: 'success', title: t('Language changed'), body: `${l.native} · ${l.english}` })
    }
    setQuery('')
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} title={t('Language preference')} description={t('Select your preferred language. The whole app switches immediately.')} size="md">
      <Input aria-label={t('Search languages')} placeholder={t('Search languages')} value={query} onChange={(e) => setQuery(e.target.value)} leading={<Search className="h-4 w-4" />} wrapperClassName="mb-3" />
      <ul role="radiogroup" aria-label={t('Languages')} className="max-h-[50vh] space-y-1 overflow-y-auto pe-1">
        {list.map((l) => {
          const active = l.code === language
          return (
            <li key={l.code}>
              <button
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => void choose(l)}
                className={cn(
                  'flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-start transition-colors',
                  active ? 'border-brand bg-brand-soft' : 'border-border bg-surface hover:border-border-strong hover:bg-surface-2',
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-fg" lang={l.code} dir={l.rtl ? 'rtl' : 'ltr'}>
                    {l.native}
                  </span>
                  <span className="block truncate text-xs text-muted">{l.english}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {l.status === 'partial' && <Badge tone="warning">{t('Translation in progress')}</Badge>}
                  {active && <Check className="h-4 w-4 text-brand-strong" aria-label={t('Selected')} />}
                </span>
              </button>
            </li>
          )
        })}
        {!list.length && <li className="px-3 py-6 text-center text-sm text-muted">{t('No language matches your search.')}</li>}
      </ul>
    </Modal>
  )
}
