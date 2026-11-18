/** Common IANA zones offered in onboarding and settings. The browser's own zone is always included. */
const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Shanghai',
  'Asia/Dhaka',
  'Asia/Karachi',
  'Asia/Kathmandu',
  'Asia/Colombo',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Madrid',
  'Africa/Johannesburg',
  'Africa/Nairobi',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Australia/Sydney',
  'Pacific/Auckland',
  'UTC',
]

export function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

function offsetLabel(tz: string) {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')
    return part?.value?.replace('GMT', 'UTC') ?? ''
  } catch {
    return ''
  }
}

/** Options for a <Select>, with `extra` zones (e.g. the user's saved zone) merged in. */
export function timezoneOptions(...extra: (string | undefined)[]) {
  const zones = Array.from(new Set([browserTimezone(), ...extra.filter(Boolean) as string[], ...COMMON_TIMEZONES]))
  return zones.map((tz) => {
    const off = offsetLabel(tz)
    return { value: tz, label: `${tz.replace(/_/g, ' ')}${off ? ` (${off === 'UTC' ? 'UTC+0' : off})` : ''}` }
  })
}
