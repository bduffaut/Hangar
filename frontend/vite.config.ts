import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin } from 'vite'
import { contract } from '../packages/shared/src/contract.ts'
import { hoverOnlyWhereItExists } from './src/lib/hover.ts'

/**
 * The client needs only each endpoint's method, path and access level (D75). Working them out
 * here, at build time, keeps the contract's schemas (and the validation library behind them) out
 * of the bundle every page loads.
 */
function endpoints(): Plugin {
  const id = 'virtual:hangar-endpoints'
  return {
    name: 'hangar-endpoints',
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load(loaded) {
      if (loaded !== `\0${id}`) return null
      const table = Object.fromEntries(
        Object.entries(contract).map(([name, e]) => [
          name,
          { method: e.method, path: e.path, access: e.access },
        ]),
      )
      return `export default ${JSON.stringify(table)}`
    },
  }
}

export default defineConfig({
  plugins: [vue(), endpoints()],
  css: { postcss: { plugins: [hoverOnlyWhereItExists()] } },
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://localhost:3000', ws: true } },
  },
})
