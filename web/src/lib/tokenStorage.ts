const ACCESS = 'tm_access_token'
const REFRESH = 'tm_refresh_token'

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn()
  } catch {
    return fallback
  }
}

export const tokenStorage = {
  getAccess: () => safe(() => localStorage.getItem(ACCESS), null),
  getRefresh: () => safe(() => localStorage.getItem(REFRESH), null),
  set(access: string, refresh: string) {
    safe(() => {
      localStorage.setItem(ACCESS, access)
      localStorage.setItem(REFRESH, refresh)
    }, undefined)
  },
  clear() {
    safe(() => {
      localStorage.removeItem(ACCESS)
      localStorage.removeItem(REFRESH)
    }, undefined)
  },
}
