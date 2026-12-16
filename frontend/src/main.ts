import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { installDashboardPlugins } from './dashboard/index.ts'
import { router } from './router.ts'
import './theme/base.css'
import { installThemeVariables } from './theme/css.ts'
import { installUi } from './ui/index.ts'
import { reloadOnce } from './lib/staleBuild.ts'

installThemeVariables()
// A code file this page asks for after an update may be gone: load the page fresh, once.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnce(`${location.pathname}${location.search}${location.hash}`)) event.preventDefault()
})
installDashboardPlugins()

const app = createApp(App)
app.use(createPinia())
app.use(router)
installUi(app)
app.mount('#app')
