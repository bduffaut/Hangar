import type { Ctx } from '../../context.ts'
import { INSTALLED_MODULES } from '../../installed-modules.ts'
import { createModuleRegistry, type ModuleRegistry } from './registry.ts'

export type { ModuleRegistry } from './registry.ts'
export { defineModule } from './types.ts'
export type { HangarModule, ModuleCommand, ModuleHandle, ModuleService } from './types.ts'

const registries = new WeakMap<Ctx, ModuleRegistry>()

/** The one registry for a context, with the installed modules. */
export function moduleRegistry(ctx: Ctx): ModuleRegistry {
  let registry = registries.get(ctx)
  if (!registry) {
    registry = createModuleRegistry(ctx, INSTALLED_MODULES)
    registries.set(ctx, registry)
  }
  return registry
}

/** For tests: a context's registry with other modules. */
export function useModules(ctx: Ctx, modules: Parameters<typeof createModuleRegistry>[1]) {
  const registry = createModuleRegistry(ctx, modules)
  registries.set(ctx, registry)
  return registry
}
