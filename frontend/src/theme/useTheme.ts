import { ref, watchEffect } from 'vue'
import { DARK_CLASS, DENSITY_ATTR } from './css.ts'

export type ThemePreference = 'system' | 'dark' | 'light'

const STORAGE_KEY = 'hangar.theme'
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

function readPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored === 'system' || stored === 'light' ? stored : 'dark'
  } catch {
    return 'dark'
  }
}

/** Dark by default; light or matching the system are options. Remembered per browser. */
const preference = ref<ThemePreference>(readPreference())
const systemPrefersDark = ref(systemDark.matches)
systemDark.addEventListener('change', (event) => (systemPrefersDark.value = event.matches))

export const isDark = ref(true)

watchEffect(() => {
  isDark.value =
    preference.value === 'dark' || (preference.value === 'system' && systemPrefersDark.value)
  document.documentElement.classList.toggle(DARK_CLASS, isDark.value)
})

export function useTheme() {
  return {
    preference,
    isDark,
    setPreference(next: ThemePreference) {
      preference.value = next
      try {
        if (next === 'dark') localStorage.removeItem(STORAGE_KEY)
        else localStorage.setItem(STORAGE_KEY, next)
      } catch {
        // Private browsing: the choice lasts for this visit.
      }
    },
  }
}

export type Density = 'comfortable' | 'compact'

const DENSITY_KEY = 'hangar.density'

function readDensity(): Density {
  try {
    return localStorage.getItem(DENSITY_KEY) === 'compact' ? 'compact' : 'comfortable'
  } catch {
    return 'comfortable'
  }
}

/** Comfortable by default; compact tightens spacing and controls, never the text (D94). */
const density = ref<Density>(readDensity())

watchEffect(() => {
  if (density.value === 'compact') document.documentElement.setAttribute(DENSITY_ATTR, 'compact')
  else document.documentElement.removeAttribute(DENSITY_ATTR)
})

export function useDensity() {
  return {
    density,
    setDensity(next: Density) {
      density.value = next
      try {
        if (next === 'comfortable') localStorage.removeItem(DENSITY_KEY)
        else localStorage.setItem(DENSITY_KEY, next)
      } catch {
        // Private browsing: the choice lasts for this visit.
      }
    },
  }
}
