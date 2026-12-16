// Calls back when someone comes back to a tab that sat in the background, or when the computer
// gets its connection back: the moments a page that failed to load is most likely to work.

type Target = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

export interface ReturnSources {
  window: Target
  document: Target & { visibilityState: DocumentVisibilityState }
  now?: () => number
}

/**
 * Runs `callback` when the tab becomes visible, gets focus, or goes back online. Coming back
 * usually fires two of these at once, so calls within `quietMs` of the last one are dropped.
 * Returns a function that stops listening.
 */
export function onReturn(
  callback: () => void,
  quietMs = 1500,
  sources: ReturnSources = { window, document },
): () => void {
  const now = sources.now ?? (() => Date.now())
  let last = -Infinity
  const fire = () => {
    const at = now()
    if (at - last < quietMs) return
    last = at
    callback()
  }
  const onVisibility = () => {
    if (sources.document.visibilityState === 'visible') fire()
  }
  sources.document.addEventListener('visibilitychange', onVisibility)
  sources.window.addEventListener('focus', fire)
  sources.window.addEventListener('online', fire)
  return () => {
    sources.document.removeEventListener('visibilitychange', onVisibility)
    sources.window.removeEventListener('focus', fire)
    sources.window.removeEventListener('online', fire)
  }
}
