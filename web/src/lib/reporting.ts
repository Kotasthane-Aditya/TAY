// "Who is under me": the same rule as the backend (backend/src/domain/reporting.js) and Android (TaskPermissions.isDirectReport).
// `reportsTo` is a comma-separated list of `Post`, `Name`, `Post — Name` or `Post — Name · mobile` (see ReportsToField).

export interface ReportingLead {
  id: string
  name?: string
  phone?: string
  jobRole?: string
  designationName?: string
}
export interface ReportingPerson {
  id: string
  managerId?: string
  reportsTo?: string
}

const lower = (s?: string) => (s ?? '').trim().toLowerCase()
const digits = (s?: string) => (s ?? '').replace(/\D/g, '')

export function isDirectReport(me: ReportingLead | undefined, person: ReportingPerson): boolean {
  if (!me || person.id === me.id) return false
  if (person.managerId === me.id) return true
  const myName = lower(me.name)
  const myPhone = digits(me.phone).slice(-10)
  const targets = [lower(me.jobRole), lower(me.designationName), myName].filter(Boolean)
  return (person.reportsTo ?? '')
    .split(',')
    .map(lower)
    .filter(Boolean)
    .some((token) => {
      if (targets.includes(token)) return true
      if (myPhone.length >= 7 && digits(token).length >= 7 && digits(token).slice(-10) === myPhone) return true
      const sep = token.indexOf(' — ')
      return sep !== -1 && !!myName && token.slice(sep + 3).split('·')[0].trim() === myName
    })
}

export function hasDirectReports(me: ReportingLead | undefined, people: ReportingPerson[]): boolean {
  return people.some((p) => isDirectReport(me, p))
}
