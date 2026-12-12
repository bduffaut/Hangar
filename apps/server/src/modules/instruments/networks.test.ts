import { CATALOG } from '@hangar/shared'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import { joinsInstruments } from './networks.ts'
import { prometheusUrl } from './services.ts'

const grafana = CATALOG.find((app) => app.id === 'grafana')!

describe('apps that read Instruments (D83)', () => {
  const admin = { ownerRole: 'admin' as const, hostNetwork: false, template: grafana }

  it('joins only while Instruments is on, for an admin, off the host network', () => {
    expect(joinsInstruments(admin, true)).toBe(true)
    expect(joinsInstruments(admin, false)).toBe(false)
    expect(joinsInstruments({ ...admin, ownerRole: 'member' }, true)).toBe(false)
    expect(joinsInstruments({ ...admin, hostNetwork: true }, true)).toBe(false)
    expect(joinsInstruments({ ...admin, template: { moduleNetworks: [] } }, true)).toBe(false)
    expect(joinsInstruments({ ...admin, template: null }, true)).toBe(false)
  })

  it("points Grafana's data source at Instruments' Prometheus, with a dashboard that uses it", () => {
    const files = new Map(grafana.files!.map((f) => [f.path, f.content]))
    const sources = parse(files.get('datasources/hangar.yaml')!)
    expect(sources.datasources[0]).toMatchObject({
      uid: 'hangar-instruments',
      type: 'prometheus',
      url: prometheusUrl(),
    })
    const provider = parse(files.get('dashboards/hangar.yaml')!).providers[0]
    const dashboard = JSON.parse(files.get('dashboards/hangar/computer.json')!)
    const mount = grafana.volumes.find((v) => v.name === 'provisioning')!.mountPath
    expect(provider.options.path).toBe(`${mount}/dashboards/hangar`)
    expect(dashboard.panels.length).toBeGreaterThan(0)
    for (const panel of dashboard.panels) {
      expect(panel.datasource.uid).toBe('hangar-instruments')
      expect(panel.targets[0].expr).toMatch(/node_|hangar_app_/)
    }
  })
})
