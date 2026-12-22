// The modules this build of Hangar ships with (D77). The core never imports a module; this list is
// the one place that does. Order is the order the dashboard shows them in.
import type { HangarModule } from './core/modules/types.ts'
import { clusterModule } from './modules/cluster/module.ts'
import { instrumentsModule } from './modules/instruments/module.ts'
import { mcpModule } from './modules/mcp/module.ts'
import { radarModule } from './modules/radar/module.ts'

export const INSTALLED_MODULES: HangarModule[] = [
  instrumentsModule,
  radarModule,
  clusterModule,
  mcpModule,
]
