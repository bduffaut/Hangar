import { describe, expect, it } from 'vitest'
import {
  type AskApp,
  WidgetProblem,
  readHomeAssistant,
  readUptimeKuma,
  readWidget,
} from './readers.ts'

const answering =
  (
    answers: Record<string, { status: number; body: string }>,
    seen: Record<string, string>[] = [],
  ): AskApp =>
  async (path, headers) => {
    seen.push({ path, ...headers })
    const answer = answers[path]
    if (!answer) throw new Error(`unexpected ${path}`)
    return answer
  }

describe('app widget readers (D74)', () => {
  it("reads Jellyfin's sessions: only what is playing, with progress", async () => {
    const seen: Record<string, string>[] = []
    const ask = answering(
      {
        '/Sessions?activeWithinSeconds=960': {
          status: 200,
          body: JSON.stringify([
            {
              UserName: 'ben',
              DeviceName: 'Living room',
              NowPlayingItem: {
                Name: 'Pilot',
                SeriesName: 'Severance',
                RunTimeTicks: 3_000_000_000,
              },
              PlayState: { PositionTicks: 750_000_000, IsPaused: false },
            },
            { UserName: 'sam' },
          ]),
        },
      },
      seen,
    )
    const reading = await readWidget('jellyfin', ask, 'k3y-for-jellyfin', [])
    expect(reading).toEqual({
      kind: 'jellyfin',
      sessions: 2,
      playing: [
        { user: 'ben', title: 'Pilot', series: 'Severance', paused: false, progress: 0.25 },
      ],
    })
    expect(seen[0]!.authorization).toBe('MediaBrowser Token="k3y-for-jellyfin"')
    // Nothing else the app returns comes through.
    expect(JSON.stringify(reading)).not.toContain('Living room')
  })

  it("falls back to the key's own library when Immich refuses the server statistics", async () => {
    const ask = answering({
      '/api/server/statistics': { status: 403, body: '{}' },
      '/api/assets/statistics': { status: 200, body: '{"images":120,"videos":8,"total":128}' },
    })
    expect(await readWidget('immich', ask, 'immich-key', [])).toEqual({
      kind: 'immich',
      photos: 120,
      videos: 8,
      usageBytes: null,
    })
    const admin = answering({
      '/api/server/statistics': { status: 200, body: '{"photos":5,"videos":1,"usage":2048}' },
    })
    expect(await readWidget('immich', admin, 'immich-key', [])).toMatchObject({ usageBytes: 2048 })
  })

  it('shows the chosen Home Assistant entities in order and counts lights on', () => {
    const states = JSON.stringify([
      { entity_id: 'light.kitchen', state: 'on', attributes: { friendly_name: 'Kitchen' } },
      { entity_id: 'light.hall', state: 'off', attributes: {} },
      {
        entity_id: 'sensor.outside',
        state: '4.5',
        attributes: { friendly_name: 'Outside', unit_of_measurement: '°C' },
      },
    ])
    expect(readHomeAssistant(states, ['sensor.outside', 'lock.door'])).toEqual({
      kind: 'home-assistant',
      total: 3,
      lightsOn: 1,
      entities: [
        { id: 'sensor.outside', name: 'Outside', state: '4.5', unit: '°C' },
        { id: 'lock.door', name: 'lock.door', state: 'not found', unit: null },
      ],
    })
  })

  it("reads Uptime Kuma's metrics with the key as the basic password", async () => {
    const seen: Record<string, string>[] = []
    const metrics = [
      '# HELP monitor_status Monitor Status (1 = UP, 0= DOWN, 2= PENDING, 3= MAINTENANCE)',
      'monitor_status{monitor_name="Website",monitor_type="http",monitor_url="https://a.example"} 1',
      'monitor_status{monitor_name="Say \\"hi\\"",monitor_type="ping"} 0',
      'monitor_status{monitor_name="Backup",monitor_type="push"} 3',
      'monitor_response_time{monitor_name="Website"} 120',
    ].join('\n')
    const reading = await readWidget(
      'uptime-kuma',
      answering({ '/metrics': { status: 200, body: metrics } }, seen),
      'uk1_key',
      [],
    )
    expect(reading).toEqual({
      kind: 'uptime-kuma',
      monitors: [
        { name: 'Website', state: 'up' },
        { name: 'Say "hi"', state: 'down' },
        { name: 'Backup', state: 'maintenance' },
      ],
    })
    expect(seen[0]!.authorization).toBe(`Basic ${Buffer.from(':uk1_key').toString('base64')}`)
    expect(() => readUptimeKuma('<html>login</html>')).toThrow(WidgetProblem)
  })

  it('says a refused token plainly and never passes on an unexpected answer', async () => {
    const refused = answering({ '/api/states': { status: 401, body: 'nope' } })
    await expect(readWidget('home-assistant', refused, 'token-123', [])).rejects.toThrow(
      'Home Assistant refused the token',
    )
    const odd = answering({ '/api/states': { status: 200, body: '{"not":"a list"}' } })
    await expect(readWidget('home-assistant', odd, 'token-123', [])).rejects.toThrow(
      'not what Hangar expected',
    )
  })
})
