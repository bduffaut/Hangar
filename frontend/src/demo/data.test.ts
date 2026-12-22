import { contract, schemas } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  demoAccount,
  demoDeployments,
  demoInsight,
  demoInstruments,
  demoMcp,
  demoModules,
  demoRadar,
  demoLog,
  demoProjects,
  demoProjectVisitors,
  demoSample,
  demoSession,
  demoSettings,
  demoStats,
  demoUsers,
  demoSystemInfo,
  demoVisitorsSettings,
} from './data.ts'

// The tour renders the real dashboard, so its sample data must match the API contract exactly.
describe('the sample hangar', () => {
  it('matches the contract', () => {
    expect(() => contract.me.response.parse(demoSession)).not.toThrow()
    expect(() => contract.listUsers.response.parse(demoUsers)).not.toThrow()
    expect(() => contract.listProjects.response.parse(demoProjects())).not.toThrow()
    expect(() => contract.flightStats.response.parse(demoStats())).not.toThrow()
    expect(() => contract.systemInfo.response.parse(demoSystemInfo)).not.toThrow()
    expect(() => contract.getSettings.response.parse(demoSettings)).not.toThrow()
    expect(() => contract.getAccount.response.parse(demoAccount)).not.toThrow()
    expect(() => schemas.metricsSample.parse(demoSample())).not.toThrow()
    expect(() => contract.getVisitors.response.parse(demoVisitorsSettings())).not.toThrow()
    expect(() => contract.listModules.response.parse(demoModules())).not.toThrow()
    expect(() => contract.mcpOverview.response.parse(demoMcp())).not.toThrow()
    expect(() => contract.radarOverview.response.parse(demoRadar())).not.toThrow()
    for (const range of ['1h', '24h', '7d'] as const) {
      expect(() =>
        contract.instrumentsOverview.response.parse(demoInstruments(range)),
      ).not.toThrow()
    }
    for (const project of demoProjects()) {
      const list = demoDeployments(project.id)
      expect(() => contract.listDeployments.response.parse(list)).not.toThrow()
      for (const d of list) expect(() => z.array(schemas.logLine).parse(demoLog(d))).not.toThrow()
      expect(() => contract.projectInsight.response.parse(demoInsight(project.id))).not.toThrow()
      for (const range of ['24h', '7d', '30d'] as const) {
        const visitors = demoProjectVisitors(project.id, range)
        expect(() => contract.projectVisitors.response.parse(visitors)).not.toThrow()
      }
    }
  })

  it('has a live version for every app that has ever deployed successfully', () => {
    for (const project of demoProjects()) {
      expect(project.current?.status).toBe('ready')
      expect(project.recent.length).toBeGreaterThan(0)
    }
  })
})
