import { type LocalCatalogProblem, type Session, setLocalCatalog } from '@hangar/shared'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api, ApiError, onUnauthorized, setCsrfToken } from '../api/client.ts'
import { demoSession } from '../demo/data.ts'
import { IS_SITE } from '../demo/mode.ts'

/** Who is signed in, and whether the server still needs its first-run setup. */
export const useSessionStore = defineStore('session', () => {
  const session = ref<Session | null>(null)
  const needsSetup = ref<boolean | null>(null)
  /** The sign-in page offers "Sign in with GitHub". */
  const githubSignIn = ref(false)
  const loaded = ref(false)
  /** True when the server could not be reached on first load. */
  const unreachable = ref(false)
  /** Manifests in the server's catalog.d that were left out, and why (admins only). */
  const localCatalogProblems = ref<LocalCatalogProblem[]>([])

  const signedIn = computed(() => session.value !== null)
  const username = computed(() => session.value?.user.username ?? null)
  const isAdmin = computed(() => session.value?.user.role === 'admin')

  function apply(next: Session | null) {
    session.value = next
    setCsrfToken(next?.csrfToken ?? null)
  }

  onUnauthorized(() => apply(null))

  /**
   * This server's own catalog apps (D79), merged into catalogApp() and catalogApps() before any
   * page that lists or installs apps is drawn. Hangar's own catalog still shows if this fails.
   */
  async function loadLocalCatalog() {
    if (IS_SITE || !session.value) return
    const local = await api('localCatalog').catch(() => null)
    setLocalCatalog(local?.apps ?? [])
    localCatalogProblems.value = local?.problems ?? []
  }

  /** Learns the current state once, on first navigation. */
  async function load() {
    if (loaded.value) return
    if (IS_SITE) {
      // The site's tour: always the sample hangar's owner. There is no server to ask.
      needsSetup.value = false
      apply(demoSession)
      loaded.value = true
      return
    }
    try {
      const status = await api('setupStatus')
      needsSetup.value = status.needsSetup
      githubSignIn.value = status.githubSignIn
    } catch {
      unreachable.value = true
      return
    }
    if (!needsSetup.value) {
      try {
        apply(await api('me'))
      } catch (e) {
        // Only a 401 means signed out; anything else is Hangar not answering for a moment.
        if (!(e instanceof ApiError && e.status === 401)) {
          unreachable.value = true
          return
        }
        apply(null)
      }
    }
    unreachable.value = false
    await loadLocalCatalog()
    loaded.value = true
  }

  return {
    session,
    needsSetup,
    githubSignIn,
    unreachable,
    localCatalogProblems,
    signedIn,
    /** On the site's tour (demo/mode.ts). */
    demo: IS_SITE,
    username,
    isAdmin,
    load,
    /** Signs in with a session the server just issued (a redeemed link, a changed password). */
    apply,
    async completeSetup(body: { setupCode: string; username: string; password: string }) {
      apply(await api('setupComplete', { body }))
      needsSetup.value = false
    },
    async login(username: string, password: string) {
      apply(await api('login', { body: { username, password } }))
      await loadLocalCatalog()
    },
    async logout() {
      await api('logout').catch(() => {})
      apply(null)
    },
  }
})
