// What a module is (D77). A module is a part of Hangar that can be turned on and off in hangar.yml:
// it brings its own settings, API routes, background services, `hangar` commands and dashboard
// pages. The core knows modules only through this interface and never imports one.
import type { ModulePage } from '@hangar/shared'
import type { ModuleSettingsSchema } from '@hangar/shared/config'
import type { z } from 'zod'
import type { Ctx } from '../../context.ts'
import type { Http } from '../../http/server.ts'

/** What a module's routes and commands can ask about the module itself. */
export interface ModuleHandle<T> {
  /** Its settings as hangar.yml has them now, with defaults filled in. */
  settings(): Promise<T>
  enabled(): Promise<boolean>
}

/**
 * Something that runs in the background while the module is on, such as a container. `ensure` is
 * called when the module is turned on, at start, and again when its settings change, so it must
 * converge rather than assume it starts from nothing. `stop` is called when it is turned off.
 */
export interface ModuleService<T> {
  name: string
  ensure(ctx: Ctx, settings: T): Promise<void>
  stop(ctx: Ctx): Promise<void>
  running(ctx: Ctx): Promise<boolean>
}

/**
 * Work a module does on a schedule while it is on, in the worker, like a check every few minutes.
 * A task that throws is logged and runs again at its next time; one still running is not started
 * twice.
 */
export interface ModuleTask<T> {
  name: string
  /** Runs when the minute since the epoch is a multiple of this: 1 is every minute. */
  everyMinutes: number
  run(ctx: Ctx, settings: T, now: Date): Promise<void>
}

/** `hangar <module> <name> …`. Returns the exit code. */
export interface ModuleCommand<T> {
  name: string
  summary: string
  /** Admins only, like `hangar config apply`. */
  adminOnly?: boolean
  run(
    ctx: Ctx,
    input: { args: string[]; settings: T; print: (line: string) => void },
  ): Promise<number>
}

export interface HangarModule<S extends ModuleSettingsSchema = ModuleSettingsSchema> {
  /** Its key under `modules:` in hangar.yml and in /api/m/<id>. */
  id: string
  name: string
  description: string
  /** Its settings, each optional with a default, so `enabled: true` alone is enough. */
  settings: S
  /** Whether it is on when hangar.yml does not mention it. */
  defaultEnabled: boolean
  /** Registers routes; every path must start with /api/m/<id>/. They answer 404 while it is off. */
  routes?(http: Http, module: ModuleHandle<z.output<S>>): void
  services?: ModuleService<z.output<S>>[]
  tasks?: ModuleTask<z.output<S>>[]
  commands?: ModuleCommand<z.output<S>>[]
  /** Pages the dashboard shows in its navigation while the module is on. */
  pages?: ModulePage[]
}

/** Keeps a module's settings type when it is defined. */
export const defineModule = <S extends ModuleSettingsSchema>(module: HangarModule<S>) => module
