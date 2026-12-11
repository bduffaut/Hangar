import type { AlertView } from '@hangar/shared'
import { ref } from 'vue'
import { api } from '../api/client.ts'

// The signed-in person's alerts (D66), shared by the bell in the rail and its list. Checked once a
// minute while the app is open, and again when the tab comes back into view.

const POLL_MS = 60_000

const alerts = ref<AlertView[]>([])
const unread = ref(0)
const loaded = ref(false)
let timer: ReturnType<typeof setInterval> | null = null
let users = 0

async function load() {
  const list = await api('listAlerts').catch(() => null)
  if (!list) return
  alerts.value = list.alerts
  unread.value = list.unread
  loaded.value = true
}

async function markAllRead() {
  if (unread.value === 0) return
  const now = new Date().toISOString()
  alerts.value = alerts.value.map((a) => (a.readAt ? a : { ...a, readAt: now }))
  unread.value = 0
  await api('readAlerts', { body: {} }).catch(() => load())
}

const onVisible = () => {
  if (document.visibilityState === 'visible') void load()
}

export function useAlerts() {
  return {
    alerts,
    unread,
    loaded,
    load,
    markAllRead,
    /** Starts checking; call `stop` when the component that started it goes away. */
    start() {
      users += 1
      if (timer) return
      void load()
      timer = setInterval(() => void load(), POLL_MS)
      document.addEventListener('visibilitychange', onVisible)
    },
    stop() {
      users = Math.max(0, users - 1)
      if (users > 0 || !timer) return
      clearInterval(timer)
      timer = null
      document.removeEventListener('visibilitychange', onVisible)
    },
  }
}
