/* global document, window */
// Runs before the first paint, so a visitor who chose the light theme never sees a flash of the
// dark canvas while the app loads. The app takes over the class once it starts.
try {
  const choice = localStorage.getItem('hangar.theme')
  const light =
    choice === 'light' ||
    (choice === 'system' && !window.matchMedia('(prefers-color-scheme: dark)').matches)
  if (light) document.documentElement.classList.remove('hg-dark')
} catch {
  // Storage is off (private browsing): stay dark, the default.
}
