import { describe, expect, it } from 'vitest'
import {
  appAdvancedInput,
  cleanAdvanced,
  effectiveReplicas,
  replicasProblem,
  type ReplicaFacts,
} from './advanced.ts'

const stateless: ReplicaFacts = {
  web: true,
  hostNetwork: false,
  keptStorage: false,
  ports: 0,
  devices: 0,
}

describe('copies (D84)', () => {
  it('takes from one to eight copies', () => {
    expect(appAdvancedInput.safeParse({ replicas: 3 }).success).toBe(true)
    expect(appAdvancedInput.safeParse({ replicas: 0 }).success).toBe(false)
    expect(appAdvancedInput.safeParse({ replicas: 9 }).success).toBe(false)
    expect(appAdvancedInput.safeParse({ replicas: 1.5 }).success).toBe(false)
  })

  it('stores nothing for one copy, the default', () => {
    expect(cleanAdvanced({ replicas: 1 })).toEqual({})
    expect(cleanAdvanced({ replicas: 2, cpus: 1 })).toEqual({ replicas: 2, cpus: 1 })
  })

  it('allows copies only for a stateless web app', () => {
    expect(replicasProblem(stateless)).toBeNull()
    expect(replicasProblem({ ...stateless, web: false })).toMatch(/web app/)
    expect(replicasProblem({ ...stateless, hostNetwork: true })).toMatch(/own network/)
    expect(replicasProblem({ ...stateless, ports: 1 })).toMatch(/ports/)
    expect(replicasProblem({ ...stateless, devices: 1 })).toMatch(/USB/)
    expect(replicasProblem({ ...stateless, keptStorage: true })).toMatch(/storage/)
  })

  it('runs one copy when something rules copies out', () => {
    expect(effectiveReplicas({}, stateless)).toBe(1)
    expect(effectiveReplicas({ replicas: 4 }, stateless)).toBe(4)
    expect(effectiveReplicas({ replicas: 4 }, { ...stateless, keptStorage: true })).toBe(1)
  })
})
