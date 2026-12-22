import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import { messageOf } from '../api/client.ts'

/**
 * Loads something when the component appears and again every `everyMs` while the page is in sight.
 * An error keeps what was loaded before, so a hiccup does not blank the page.
 */
export function usePolled<T>(load: () => Promise<T>, everyMs: number) {
  const data = ref(null) as Ref<T | null>
  const error = ref<string | null>(null)
  let turn = 0
  async function refresh() {
    const mine = ++turn
    try {
      const loaded = await load()
      // A slower, older answer never replaces a newer one.
      if (mine === turn) {
        data.value = loaded
        error.value = null
      }
    } catch (e) {
      if (mine === turn) error.value = messageOf(e)
    }
  }
  let timer: ReturnType<typeof setInterval> | null = null
  onMounted(() => {
    void refresh()
    timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, everyMs)
  })
  onBeforeUnmount(() => {
    if (timer) clearInterval(timer)
    turn++
  })
  return { data, error, refresh }
}
