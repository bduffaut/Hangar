declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent
  export default component
}

interface ImportMetaEnv {
  /** '1' builds the public site (front page, guides, tour) instead of the dashboard. */
  readonly VITE_HANGAR_SITE?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare module 'virtual:hangar-endpoints' {
  import type { Contract, EndpointName } from '@hangar/shared'
  /** Each endpoint's method, path and access, read from the contract when the dashboard is built. */
  const endpoints: Record<
    EndpointName,
    {
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
      path: string
      access: Contract[EndpointName]['access']
    }
  >
  export default endpoints
}
