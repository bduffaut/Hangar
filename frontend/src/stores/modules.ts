import { api } from '../api/client.ts'
import type { ModuleView } from '@hangar/shared'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

/** The dashboard's view for each module page, by the path the module gives for it. */
export const MODULE_ROUTES: Record<string, string> = {
  '/m/instruments': 'instruments',
  '/m/radar': 'radar',
  '/m/cluster': 'cluster',
}

/**
 * The server's modules (D77): which are on, and the pages they add to the navigation. Members see
 * only the ones that are on; admins see every installed module, to turn it on or off.
 */
export const useModulesStore = defineStore('modules', () => {
  const modules = ref<ModuleView[]>([])
  const loaded = ref(false)

  const pages = computed(() => modules.value.filter((m) => m.enabled).flatMap((m) => m.pages))

  async function load(force = false) {
    if (loaded.value && !force) return
    const list = await api('listModules').catch(() => null)
    if (list) modules.value = list.modules
    loaded.value = true
  }

  async function setEnabled(id: string, enabled: boolean) {
    const view = await api('setModuleEnabled', { params: { id }, body: { enabled } })
    modules.value = modules.value.map((m) => (m.id === id ? view : m))
  }

  const isOn = (id: string) => modules.value.some((m) => m.id === id && m.enabled)

  return { modules, loaded, pages, load, setEnabled, isOn }
})
