import { contract, WATCH_RANGES } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import * as watch from './watch.ts'

describe('the tour’s Security page', () => {
  it('answers in the shapes a real Hangar uses', () => {
    for (const range of WATCH_RANGES) contract.watchOverview.response.parse(watch.demoWatch(range))
    contract.watchLive.response.parse(watch.demoLive(0))
    contract.watchAddresses.response.parse(watch.demoAddresses(true))
    contract.watchBlocks.response.parse(watch.demoBlocks())
    contract.watchConnections.response.parse(watch.demoConnections())
    contract.watchActivity.response.parse(watch.demoActivity())
  })
  it('opens every address it lists, and blocks it', () => {
    for (const { address } of watch.demoAddresses(true).addresses)
      contract.watchAddress.response.parse(watch.demoAddress(address))
    const { blocks } = watch.demoBlock({ address: '203.0.113.77', hours: 24 })
    contract.watchBlocks.response.parse({ blocks, autoBlock: false })
    expect(watch.demoAddress('203.0.113.77')!.address.blocked).toBe(true)
    expect(watch.demoUnblock(blocks[0]!.id).blocks).toHaveLength(1)
  })
  it('shows new live requests only once', () => {
    const newest = watch.demoLive(0).requests[0]!.id
    expect(watch.demoLive(newest).requests.length).toBeLessThan(3)
  })
})
