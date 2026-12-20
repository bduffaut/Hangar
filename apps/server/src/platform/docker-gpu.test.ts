import { describe, expect, it } from 'vitest'
import { gpuHostConfig, hasNvidiaRuntime } from './docker.ts'

describe('the graphics chip for apps (D97)', () => {
  it('gives nothing when the switch is off', () => {
    expect(gpuHostConfig(false, true)).toEqual({ devices: [], deviceRequests: [] })
    expect(gpuHostConfig(undefined, true)).toEqual({ devices: [], deviceRequests: [] })
  })

  it('gives /dev/dri only on a computer without the NVIDIA runtime', () => {
    const gpu = gpuHostConfig(true, false)
    expect(gpu.devices).toEqual([
      { PathOnHost: '/dev/dri', PathInContainer: '/dev/dri', CgroupPermissions: 'rwm' },
    ])
    expect(gpu.deviceRequests).toEqual([])
  })

  it('also asks for every NVIDIA card when Docker has the NVIDIA runtime', () => {
    expect(gpuHostConfig(true, true).deviceRequests).toEqual([
      { Driver: 'nvidia', Count: -1, Capabilities: [['gpu']] },
    ])
  })

  it('reads the runtime from docker info', () => {
    expect(hasNvidiaRuntime({ Runtimes: { runc: {}, nvidia: {} } })).toBe(true)
    expect(hasNvidiaRuntime({ Runtimes: { runc: {} } })).toBe(false)
    expect(hasNvidiaRuntime({})).toBe(false)
  })
})
