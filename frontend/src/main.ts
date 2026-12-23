import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { installDashboardPlugins } from './dashboard/index.ts'
import { router } from './router.ts'
import './theme/base.css'
import { installThemeVariables } from './theme/css.ts'
import { installUi } from './ui/index.ts'
import { reloadOnce } from './lib/staleBuild.ts'
import { reportFault } from './lib/faults.ts'
import { smoothDetails } from './lib/expand.ts'
import { errorCopy } from '@hangar/shared'

installThemeVariables()
// A code file this page asks for after an update may be gone: load the page fresh, once.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnce(`${location.pathname}${location.search}${location.hash}`)) event.preventDefault()
})
installDashboardPlugins()

const app = createApp(App)
// Anything no page caught still gets an answer on screen, never a silent dead button.
app.config.errorHandler = (error, _instance, info) => {
  console.error(error, info)
  reportFault(error, errorCopy.unexpected)
}
window.addEventListener('unhandledrejection', (event) => {
  console.error(event.reason)
  reportFault(event.reason, errorCopy.unexpected)
})
app.use(createPinia())
app.use(router)
installUi(app)
app.mount('#app')
// Safari on iPhones shows a pressed state only on a page that listens for touches.
document.addEventListener('touchstart', () => {}, { passive: true })
smoothDetails()
