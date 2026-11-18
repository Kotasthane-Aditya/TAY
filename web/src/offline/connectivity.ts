// Single source of truth for "can we reach the network?".
// Combines navigator.onLine with a developer toggle that simulates offline mode,
// so the offline queue can be exercised without unplugging anything.

type Listener = (online: boolean) => void
const listeners = new Set<Listener>()
let simulatedOffline = false

function compute() {
  return !simulatedOffline && (typeof navigator === 'undefined' || navigator.onLine)
}

let last = compute()
function emit() {
  const now = compute()
  if (now === last) return
  last = now
  listeners.forEach((l) => l(now))
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', emit)
  window.addEventListener('offline', emit)
}

export const connectivity = {
  isOnline: compute,
  isSimulatedOffline: () => simulatedOffline,
  setSimulatedOffline(v: boolean) {
    simulatedOffline = v
    emit()
  },
  subscribe(l: Listener) {
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  },
}
