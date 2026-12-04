import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { useNavigate } from 'react-router'
import { addDays, format } from 'date-fns'
import { AlertCircle, Check, CheckCircle2, Download, FileSpreadsheet, RotateCcw, Upload, XCircle } from 'lucide-react'
import type { BulkCreateResponse, BulkCreateRow } from '@/api/contracts'
import { taskApi } from '@/api/services'
import { Badge, Button, Card, CardHeader, Checkbox, PageHeader, Select, Spinner } from '@/components/ui/primitives'
import { cn, fmtBytes } from '@/lib/format'
import { useLookupStore } from '@/store/lookupStore'
import { useTaskStore } from '@/store/taskStore'
import { toast } from '@/store/uiStore'
import { downloadWorkbook, errorMessage, stamp } from './shared'
import { t as tGlobal, useT, tx } from '@/i18n'

const MAX_BYTES = 5 * 1024 * 1024
const MAX_ROWS = 1000
const PREVIEW_ROWS = 50

type FieldKey = 'title' | 'description' | 'category' | 'priority' | 'dueDate' | 'assigneeEmails' | 'tags'

const FIELDS: { key: FieldKey; label: string; required?: boolean; aliases: string[] }[] = [
  { key: 'title', label: tx('Title'), required: true, aliases: ['title', 'task', 'task title', 'task name', 'name', 'subject', 'action item'] },
  { key: 'description', label: tx('Description'), aliases: ['description', 'desc', 'details', 'detail', 'notes', 'note'] },
  { key: 'category', label: tx('Category'), aliases: ['category', 'category prefix', 'prefix', 'department', 'dept', 'project', 'client'] },
  { key: 'priority', label: tx('Priority'), aliases: ['priority', 'prio', 'urgency', 'importance'] },
  { key: 'dueDate', label: tx('Due Date'), aliases: ['due date', 'due', 'deadline', 'duedate', 'due on', 'due at', 'date'] },
  { key: 'assigneeEmails', label: tx('Assignee Emails'), aliases: ['assignee emails', 'assignee email', 'assignees', 'assignee', 'emails', 'email', 'assigned to', 'owner', 'owner email'] },
  { key: 'tags', label: tx('Tags'), aliases: ['tags', 'tag', 'labels', 'label', 'keywords'] },
]

type Mapping = Record<FieldKey, number>
interface ParsedRow {
  rowNumber: number
  values: Record<FieldKey, string>
}
interface Parsed {
  fileName: string
  size: number
  headers: string[]
  cells: unknown[][]
  rowNumbers: number[]
}
type Result = BulkCreateResponse['results'][number]

const norm = (s: string) => s.toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim()

function autoMap(headers: string[]): Mapping {
  const n = headers.map((h) => norm(String(h)))
  const used = new Set<number>()
  const m = {} as Mapping
  for (const f of FIELDS) {
    let idx = -1
    // English aliases plus the column title in the interface language (templates are downloaded in that language).
    for (const a of [...f.aliases, norm(tGlobal(f.label))]) {
      idx = n.findIndex((h, i) => h === a && !used.has(i))
      if (idx >= 0) break
    }
    if (idx >= 0) used.add(idx)
    m[f.key] = idx
  }
  return m
}

async function cellToString(v: unknown, isDate: boolean): Promise<string> {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) {
    if (isNaN(+v)) return ''
    // SheetJS dates can be a few seconds off; round to the nearest minute.
    const d = new Date(Math.round(v.getTime() / 60000) * 60000)
    return d.getHours() === 0 && d.getMinutes() === 0 ? format(d, 'yyyy-MM-dd') : format(d, "yyyy-MM-dd'T'HH:mm")
  }
  if (typeof v === 'number' && isDate) {
    const XLSX = await import('xlsx')
    const p = XLSX.SSF.parse_date_code(v)
    if (p) {
      const date = `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`
      return p.H || p.M ? `${date}T${String(p.H).padStart(2, '0')}:${String(p.M).padStart(2, '0')}` : date
    }
  }
  return String(v).trim()
}

export default function BulkUploadPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const { categories, load } = useLookupStore()
  const fileInput = useRef<HTMLInputElement>(null)
  const [templateDone, setTemplateDone] = useState(false)
  const [parsing, setParsing] = useState(false)
  const [fileError, setFileError] = useState<string>()
  const [dragging, setDragging] = useState(false)
  const [parsed, setParsed] = useState<Parsed>()
  const [mapping, setMapping] = useState<Mapping>()
  const [showMapping, setShowMapping] = useState(false)
  const [rows, setRows] = useState<ParsedRow[]>([])
  const [validation, setValidation] = useState<Map<number, Result>>()
  const [validating, setValidating] = useState(false)
  const [errorsOnly, setErrorsOnly] = useState(false)
  const [importing, setImporting] = useState(false)
  const [imported, setImported] = useState<BulkCreateResponse>()

  useEffect(() => {
    void load()
  }, [load])

  // Rebuild row values whenever the mapping changes.
  useEffect(() => {
    if (!parsed || !mapping) return setRows([])
    let cancelled = false
    void (async () => {
      const out: ParsedRow[] = []
      for (let i = 0; i < parsed.cells.length; i++) {
        const r = parsed.cells[i]
        const values = {} as Record<FieldKey, string>
        for (const f of FIELDS) values[f.key] = mapping[f.key] >= 0 ? await cellToString(r[mapping[f.key]], f.key === 'dueDate') : ''
        out.push({ rowNumber: parsed.rowNumbers[i], values })
      }
      if (!cancelled) setRows(out)
    })()
    return () => {
      cancelled = true
    }
  }, [parsed, mapping])

  const step = imported ? 5 : validation ? 4 : parsed ? 3 : templateDone ? 2 : 1
  const counts = useMemo(() => {
    if (!validation) return undefined
    const ok = rows.filter((r) => validation.get(r.rowNumber)?.ok).length
    return { ok, failed: rows.length - ok }
  }, [validation, rows])

  async function downloadTemplate() {
    const pick = (pref: string, i: number) => categories.find((c) => c.prefix === pref && c.active)?.prefix ?? categories.filter((c) => c.active)[i]?.prefix ?? pref
    const d1 = format(addDays(new Date(), 7), 'yyyy-MM-dd')
    const d2 = format(addDays(new Date(), 10), 'yyyy-MM-dd')
    try {
      await downloadWorkbook(
        'bulk-task-template.xlsx',
        [
          {
            name: t('Tasks'),
            widths: [36, 40, 12, 10, 14, 40, 24],
            rows: [
              FIELDS.map((f) => t(f.label)),
              ['Prepare onboarding kit for new joiners', 'Laptop, ID card and welcome pack', pick('HR', 0), 'High', d1, 'employee@acme.test', 'onboarding, q4'],
              ['Reconcile vendor invoices', 'Match September invoices with purchase orders', pick('FIN', 1), 'Medium', d2, 'employee@acme.test; karan@acme.test', 'finance'],
            ],
          },
          {
            name: t('Instructions'),
            widths: [20, 90],
            rows: [
              [t('Column'), t('How to fill it')],
              [t('Title'), t('Required. Short action, e.g. "Submit audit report".')],
              [t('Description'), t('Optional details.')],
              [t('Category'), t('Optional. Category prefix or name. Available: {list}. Tasks get the next number in that category (e.g. HR-0001).', { list: categories.filter((c) => c.active).map((c) => `${c.prefix} (${c.name})`).join(', ') || 'HR, FIN' })],
              [t('Priority'), t('High, Medium or Low. Defaults to Medium.')],
              [t('Due Date'), t('yyyy-mm-dd (or a date cell). Date-only deadlines default to 6:00 PM.')],
              [t('Assignee Emails'), t('Emails of active employees, separated by ; or ,. Leave blank to assign to yourself.')],
              [t('Tags'), t('Optional, separated by commas.')],
              ['', ''],
              [t('Limits'), t('Up to {rows} rows and {size} per file. Keep the header row as the first row of the "Tasks" sheet.', { rows: MAX_ROWS, size: fmtBytes(MAX_BYTES) })],
            ],
          },
        ],
      )
      setTemplateDone(true)
    } catch (e) {
      toast({ kind: 'error', title: t('Could not create template'), body: errorMessage(e) })
    }
  }

  function reset() {
    setParsed(undefined)
    setMapping(undefined)
    setRows([])
    setValidation(undefined)
    setImported(undefined)
    setFileError(undefined)
    setErrorsOnly(false)
    if (fileInput.current) fileInput.current.value = ''
  }

  async function handleFile(file?: File) {
    if (!file) return
    reset()
    if (!/\.(csv|xlsx|xls)$/i.test(file.name)) return setFileError(t('Upload a .csv or .xlsx file.'))
    if (file.size > MAX_BYTES) return setFileError(t('File is {size}. The limit is {limit}.', { size: fmtBytes(file.size), limit: fmtBytes(MAX_BYTES) }))
    setParsing(true)
    try {
      const XLSX = await import('xlsx')
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true })
      const sheetName = wb.SheetNames.find((n) => n.toLowerCase() === 'tasks' || n === t('Tasks')) ?? wb.SheetNames[0]
      const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, defval: '', raw: true, blankrows: true })
      const headerIdx = aoa.findIndex((r) => r.some((c) => String(c).trim() !== ''))
      if (headerIdx < 0) throw new Error(t('The file is empty.'))
      const headers = aoa[headerIdx].map((h) => String(h).trim())
      const cells: unknown[][] = []
      const rowNumbers: number[] = []
      aoa.slice(headerIdx + 1).forEach((r, i) => {
        if (r.some((c) => String(c ?? '').trim() !== '')) {
          cells.push(r)
          rowNumbers.push(headerIdx + i + 2)
        }
      })
      if (!cells.length) throw new Error(t('No data rows found under the header row.'))
      if (cells.length > MAX_ROWS) throw new Error(t('The file has {count} rows. The limit is {limit} per upload — split it into smaller files.', { count: cells.length, limit: MAX_ROWS }))
      const m = autoMap(headers)
      const known = new Set(Object.values(m).filter((i) => i >= 0))
      const unknownHeaders = headers.some((h, i) => h && !known.has(i))
      setParsed({ fileName: file.name, size: file.size, headers, cells, rowNumbers })
      setMapping(m)
      setShowMapping(m.title < 0 || unknownHeaders)
      setTemplateDone(true)
    } catch (e) {
      setFileError(errorMessage(e, t('Could not read this file.')))
    } finally {
      setParsing(false)
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    void handleFile(e.dataTransfer.files?.[0])
  }

  const toRequest = (r: ParsedRow): BulkCreateRow => ({
    rowNumber: r.rowNumber,
    title: r.values.title,
    description: r.values.description || undefined,
    category: r.values.category || undefined,
    priority: r.values.priority || undefined,
    dueDate: r.values.dueDate || undefined,
    assigneeEmails: r.values.assigneeEmails || undefined,
    tags: r.values.tags || undefined,
  })

  async function validate() {
    if (!mapping || mapping.title < 0) return toast({ kind: 'warning', title: t('Map the Title column first') })
    setValidating(true)
    try {
      const res = await taskApi.bulk({ rows: rows.map(toRequest), dryRun: true })
      setValidation(new Map(res.results.map((r) => [r.rowNumber, r])))
      const ok = res.results.filter((r) => r.ok).length
      toast({ kind: res.failed ? 'warning' : 'success', title: t('{ok} valid, {failed} with errors', { ok, failed: res.failed }) })
      if (res.failed) setErrorsOnly(true)
    } catch (e) {
      toast({ kind: 'error', title: t('Validation failed'), body: errorMessage(e) })
    } finally {
      setValidating(false)
    }
  }

  async function runImport() {
    if (!validation) return
    const valid = rows.filter((r) => validation.get(r.rowNumber)?.ok)
    if (!valid.length) return
    setImporting(true)
    try {
      const res = await taskApi.bulk({ rows: valid.map(toRequest), dryRun: false })
      setImported(res)
      useTaskStore.getState().bump()
      void load(true)
      toast({ kind: 'success', title: t('Imported {count, plural, one {# task} other {# tasks}}', { count: res.created }), body: res.failed ? t('{count} row(s) failed during import', { count: res.failed }) : undefined })
    } catch (e) {
      toast({ kind: 'error', title: t('Import failed'), body: errorMessage(e) })
    } finally {
      setImporting(false)
    }
  }

  async function downloadErrors() {
    const failures = new Map<number, string[]>()
    validation?.forEach((r) => !r.ok && failures.set(r.rowNumber, r.errors ?? []))
    imported?.results.forEach((r) => !r.ok && failures.set(r.rowNumber, r.errors ?? []))
    const out: (string | number)[][] = [[t('Row number'), t('Title'), t('Errors')]]
    rows.filter((r) => failures.has(r.rowNumber)).forEach((r) => out.push([r.rowNumber, r.values.title, failures.get(r.rowNumber)!.map((m) => t(m)).join('; ')]))
    await downloadWorkbook(`bulk-upload-errors-${stamp()}.xlsx`, [{ name: t('Errors'), rows: out, widths: [12, 40, 80] }])
  }

  const visible = useMemo(() => {
    const list = errorsOnly && validation ? rows.filter((r) => !validation.get(r.rowNumber)?.ok) : rows
    return list.slice(0, PREVIEW_ROWS)
  }, [rows, errorsOnly, validation])
  const filteredTotal = errorsOnly && validation ? (counts?.failed ?? 0) : rows.length
  const mappedFields = FIELDS.filter((f) => (mapping?.[f.key] ?? -1) >= 0)

  return (
    <div>
      <PageHeader title={t('Bulk upload')} subtitle={t('Create many tasks at once from a spreadsheet')} breadcrumb={t('Task manager / Bulk upload')} />
      <Stepper step={step} />

      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader title={t('1. Download the template')} subtitle={t('Fill one task per row. The Instructions sheet explains each column.')} />
          <div className="flex flex-wrap items-center gap-3 p-5">
            <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={downloadTemplate}>
              {t('Download template (.xlsx)')}</Button>
            <span className="text-xs text-subtle">{t('Columns: {list}', { list: FIELDS.map((f) => t(f.label)).join(', ') })}</span>
          </div>
        </Card>

        <Card>
          <CardHeader title={t('2. Upload your file')} subtitle={t('.csv or .xlsx, up to {bytes} and {MAX_ROWS} rows. Parsed in your browser.', { bytes: fmtBytes(MAX_BYTES), MAX_ROWS: MAX_ROWS })} action={parsed && <Button size="sm" variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={reset}>{t('Start over')}</Button>} />
          <div className="p-5">
            {!parsed ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={cn('flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors', dragging ? 'border-brand bg-brand-soft' : 'border-border-strong')}
              >
                {parsing ? (
                  <Spinner label={t('Reading file')} />
                ) : (
                  <>
                    <Upload className="h-8 w-8 text-subtle" aria-hidden />
                    <p className="text-sm text-fg">{t('Drag and drop your file here, or')}</p>
                    <Button variant="secondary" onClick={() => fileInput.current?.click()}>
                      {t('Choose file')}</Button>
                  </>
                )}
                <input ref={fileInput} type="file" accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" aria-label={t('Upload spreadsheet')} onChange={(e) => void handleFile(e.target.files?.[0])} />
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3 rounded-lg bg-surface-2 p-3">
                  <FileSpreadsheet className="h-6 w-6 text-success" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-fg">{parsed.fileName}</p>
                    <p className="text-xs text-subtle">
                      {fmtBytes(parsed.size)} · {t('{count, plural, one {# row} other {# rows}}', { count: parsed.cells.length })} · {t('{mapped} of {total} columns mapped', { mapped: mappedFields.length, total: FIELDS.length })}
                    </p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setShowMapping((s) => !s)} aria-expanded={showMapping}>
                    {showMapping ? t('Hide column mapping') : t('Edit column mapping')}
                  </Button>
                </div>
                {mapping && mapping.title < 0 && (
                  <p className="flex items-center gap-2 text-sm text-danger" role="alert">
                    <AlertCircle className="h-4 w-4" /> {t("We couldn't find a Title column. Map it below.")}
                  </p>
                )}
                {showMapping && mapping && (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {FIELDS.map((f) => (
                      <Select
                        key={f.key}
                        label={t(f.label)}
                        required={f.required}
                        value={String(mapping[f.key])}
                        onChange={(e) => {
                          setMapping({ ...mapping, [f.key]: Number(e.target.value) })
                          setValidation(undefined)
                          setImported(undefined)
                        }}
                        options={[{ value: '-1', label: t('— Not mapped —') }, ...parsed.headers.map((h, i) => ({ value: String(i), label: h || t('Column {n}', { n: i + 1 }) }))]}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
            {fileError && (
              <p className="mt-3 flex items-center gap-2 text-sm text-danger" role="alert">
                <AlertCircle className="h-4 w-4" /> {fileError}
              </p>
            )}
          </div>
        </Card>

        {parsed && (
          <Card>
            <CardHeader
              title={t('3. Preview & validate')}
              subtitle={t('Showing {shown} of {total, plural, one {# row} other {# rows}}', { shown: Math.min(PREVIEW_ROWS, filteredTotal), total: filteredTotal })}
              action={
                <Button size="sm" loading={validating} onClick={validate} disabled={!rows.length || !!imported} icon={<Check className="h-4 w-4" />}>
                  {validation ? t('Re-validate') : t('Validate')}
                </Button>
              }
            />
            {counts && (
              <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3">
                <Badge tone="success">
                  <CheckCircle2 className="h-3.5 w-3.5" /> {t('{count} valid', { count: counts.ok })}
                </Badge>
                <Badge tone={counts.failed ? 'danger' : 'neutral'}>
                  <XCircle className="h-3.5 w-3.5" /> {t('{count} with errors', { count: counts.failed })}
                </Badge>
                <Checkbox label={t('Show errors only')} checked={errorsOnly} onChange={(e) => setErrorsOnly(e.target.checked)} className="ml-auto" />
                {counts.failed > 0 && (
                  <Button size="sm" variant="ghost" icon={<Download className="h-4 w-4" />} onClick={downloadErrors}>
                    {t('Download error report')}</Button>
                )}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="bg-surface-2 text-left text-xs text-subtle uppercase">
                  <tr>
                    <th className="px-4 py-2 font-medium">{t('Row')}</th>
                    <th className="px-3 py-2 font-medium">{t('Status')}</th>
                    <th className="px-3 py-2 font-medium">{t('Title')}</th>
                    <th className="px-3 py-2 font-medium">{t('Category')}</th>
                    <th className="px-3 py-2 font-medium">{t('Priority')}</th>
                    <th className="px-3 py-2 font-medium">{t('Due date')}</th>
                    <th className="px-3 py-2 font-medium">{t('Assignees')}</th>
                    <th className="px-3 py-2 font-medium">{t('Tags')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => {
                    const res = validation?.get(r.rowNumber)
                    return (
                      <tr key={r.rowNumber} className={cn('border-t border-border align-top', res && !res.ok && 'bg-danger-soft/50')}>
                        <td className="px-4 py-2 text-muted tabular-nums">{r.rowNumber}</td>
                        <td className="px-3 py-2">
                          {!res ? (
                            <span className="text-xs text-subtle">{t('Not checked')}</span>
                          ) : res.ok ? (
                            <Badge tone="success">{t('OK')}</Badge>
                          ) : (
                            <div className="flex flex-col gap-1">
                              <Badge tone="danger">{t('Error')}</Badge>
                              <ul className="text-xs text-danger">
                                {res.errors?.map((m) => (
                                  <li key={m}>{t(m)}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </td>
                        <td className="max-w-64 px-3 py-2 text-fg">{r.values.title || <span className="text-danger">{t('(missing)')}</span>}</td>
                        <td className="px-3 py-2 text-muted">{r.values.category}</td>
                        <td className="px-3 py-2 text-muted">{r.values.priority}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-muted">{r.values.dueDate}</td>
                        <td className="max-w-56 px-3 py-2 break-words text-muted">{r.values.assigneeEmails}</td>
                        <td className="px-3 py-2 text-muted">{r.values.tags}</td>
                      </tr>
                    )
                  })}
                  {visible.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-sm text-muted">
                        {errorsOnly ? t('No rows with errors.') : t('No rows.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {validation && counts && (
          <Card>
            <CardHeader title={t('4. Import')} subtitle={imported ? t('Import finished') : t('Only valid rows are imported. Fix errors in your file and upload again to import the rest.')} />
            <div className="p-5">
              {!imported ? (
                <Button loading={importing} disabled={!counts.ok} onClick={runImport} icon={<Upload className="h-4 w-4" />}>
                  {t('Import {count, plural, one {# valid row} other {# valid rows}}', { count: counts.ok })}
                </Button>
              ) : (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap gap-3">
                    <Badge tone="success" className="px-3 py-1 text-sm">
                      {t('{count} created', { count: imported.created })}
                    </Badge>
                    {(imported.failed > 0 || counts.failed > 0) && (
                      <Badge tone="danger" className="px-3 py-1 text-sm">
                        {t('{count} not imported', { count: imported.failed + counts.failed })}
                      </Badge>
                    )}
                  </div>
                  {imported.results.some((r) => r.number) && (
                    <div>
                      <p className="mb-2 text-sm font-medium text-fg">{t('Created task numbers')}</p>
                      <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                        {imported.results
                          .filter((r) => r.ok && r.number)
                          .map((r) => (
                            <Badge key={r.rowNumber} tone="brand" className="font-mono">
                              {r.number}
                            </Badge>
                          ))}
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => navigate('/admin/tasks')}>{t('View tasks')}</Button>
                    {(imported.failed > 0 || counts.failed > 0) && (
                      <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={downloadErrors}>
                        {t('Download error report')}</Button>
                    )}
                    <Button variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={reset}>
                      {t('Upload another file')}</Button>
                  </div>
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
    </div>
  )
}

function Stepper({ step }: { step: number }) {
  const { t } = useT()
  const steps = [tx('Template'), tx('Upload'), tx('Validate'), tx('Import')]
  return (
    <ol className="mb-6 flex items-center gap-2 overflow-x-auto" aria-label={t('Progress')}>
      {steps.map((s, i) => {
        const n = i + 1
        const done = n < step
        const current = n === step
        return (
          <li key={s} className="flex items-center gap-2" aria-current={current ? 'step' : undefined}>
            <span
              className={cn(
                'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                done ? 'bg-success text-white' : current ? 'bg-brand text-brand-fg' : 'bg-surface-2 text-subtle',
              )}
            >
              {done ? <Check className="h-4 w-4" aria-label={t('Done')} /> : n}
            </span>
            <span className={cn('text-sm whitespace-nowrap', current ? 'font-medium text-fg' : 'text-muted')}>{t(s)}</span>
            {n < steps.length && <span className="mx-1 h-px w-6 bg-border sm:w-12" aria-hidden />}
          </li>
        )
      })}
    </ol>
  )
}
