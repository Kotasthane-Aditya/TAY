// Editable fields of one birthday / anniversary (manual form dialog and the AI review card share them).
import { Input, Segmented, Select } from '@/components/ui/primitives'
import { fmtPattern } from '@/lib/format'
import { daysInMonth, type CelebrationField, type CelebrationValues } from '@/lib/celebrations'
import { useT } from '@/i18n'
import type { CelebrationKind } from '@/api/contracts'
import { KindIcon } from '@/features/admin/components/celebrations'

export const monthLabel = (month: number) => fmtPattern(new Date(2000, month - 1, 1), 'LLLL', { month: 'long' })
/** "31 Dec" (never a year). 2000 is a leap year so 29 Feb is valid. */
export const dayMonthLabel = (month: number, day: number) => fmtPattern(new Date(2000, month - 1, day), 'd MMM', { day: 'numeric', month: 'short' })

export const celebrationFieldId = (prefix: string, field: CelebrationField) => `${prefix}-${field}`

interface Props {
  idPrefix: string
  values: CelebrationValues
  onChange: (patch: Partial<CelebrationValues>, field: CelebrationField) => void
  errors?: Partial<Record<CelebrationField, string>>
  disabled?: boolean
}

export function CelebrationFields({ idPrefix, values: v, onChange, errors, disabled }: Props) {
  const { t } = useT()
  const err = (f: CelebrationField) => (errors?.[f] ? t(errors[f]!) : undefined)
  const months = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: monthLabel(i + 1) }))
  const maxDay = v.month ? daysInMonth(Number(v.month), v.year ? Number(v.year) : undefined) : 31
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Segmented<CelebrationKind>
          label={t('Occasion')}
          value={v.kind}
          onChange={(kind) => onChange({ kind }, 'kind')}
          options={[
            { value: 'birthday', label: t('Birthday'), icon: <KindIcon kind="birthday" className="h-4 w-4" /> },
            { value: 'anniversary', label: t('Anniversary'), icon: <KindIcon kind="anniversary" className="h-4 w-4" /> },
          ]}
        />
      </div>
      <Input
        id={celebrationFieldId(idPrefix, 'name')}
        label={t('Name')}
        required
        wrapperClassName="sm:col-span-2"
        value={v.name}
        maxLength={200}
        disabled={disabled}
        placeholder={v.kind === 'birthday' ? t('Whose birthday is it?') : t('Whose anniversary is it?')}
        onChange={(e) => onChange({ name: e.target.value }, 'name')}
        error={err('name')}
      />
      <Input
        id={celebrationFieldId(idPrefix, 'day')}
        label={t('Day')}
        required
        type="number"
        inputMode="numeric"
        min={1}
        max={maxDay}
        value={v.day}
        disabled={disabled}
        onChange={(e) => onChange({ day: e.target.value }, 'day')}
        error={err('day')}
      />
      <Select
        id={celebrationFieldId(idPrefix, 'month')}
        label={t('Month')}
        required
        value={v.month}
        disabled={disabled}
        placeholder={t('Pick a month')}
        options={months}
        onChange={(e) => onChange({ month: e.target.value }, 'month')}
        error={err('month')}
      />
      <Input
        id={celebrationFieldId(idPrefix, 'year')}
        label={t('Year (optional)')}
        type="number"
        inputMode="numeric"
        min={1900}
        value={v.year}
        disabled={disabled}
        placeholder={v.kind === 'birthday' ? t('Birth year') : t('Year it started')}
        hint={t('Only used to show the age or the number of years.')}
        onChange={(e) => onChange({ year: e.target.value }, 'year')}
        error={err('year')}
      />
      <Input
        id={celebrationFieldId(idPrefix, 'note')}
        label={t('Note (optional)')}
        value={v.note}
        maxLength={300}
        disabled={disabled}
        placeholder={t('e.g. Wedding anniversary, send a gift')}
        onChange={(e) => onChange({ note: e.target.value }, 'note')}
        error={err('note')}
      />
    </div>
  )
}
