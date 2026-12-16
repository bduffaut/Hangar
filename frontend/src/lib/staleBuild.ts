// After Hangar is updated, a tab that was open before the update still asks for the old code
// files, which no longer exist. Loading the page fresh, once, picks up the new ones.

const KEY = 'hangar.reloaded'

/** True for the errors a browser gives when a code file it was told to load is gone or unreachable. */
export function isStaleBuildError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /dynamically imported module|Importing a module script failed|module script|Unable to preload CSS/i.test(
    message,
  )
}

/**
 * Loads `path` fresh unless this tab already did so for the same page, so a file that is truly
 * missing cannot reload the page forever. Returns whether it reloaded.
 */
export function reloadOnce(
  path: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> = sessionStorage,
  go: (path: string) => void = (to) => window.location.assign(to),
): boolean {
  if (storage.getItem(KEY) === path) return false
  storage.setItem(KEY, path)
  go(path)
  return true
}
