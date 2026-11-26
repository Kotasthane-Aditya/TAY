// Keeps the interface language in step with the account (GET/PUT /user/preferences).
// Local storage is the source for startup (works offline and before sign-in); the server value wins when you sign in on
// another device. Every failure is swallowed: the language chosen on this device is never lost.
import { http } from '@/api/http'

interface Prefs {
  language: string | null
}

export const prefsApi = {
  get: () => http.get<Prefs>('/user/preferences'),
  put: (language: string) => http.put<Prefs>('/user/preferences', { language }),
}
