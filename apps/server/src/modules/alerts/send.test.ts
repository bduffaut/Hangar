import { describe, expect, it } from 'vitest'
import type { AlertChannel } from '@hangar/shared'
import { channelRequest, internalAddress } from './send.ts'

const alert = {
  title: 'blog: deploy #4 failed',
  body: 'The build failed.',
  kind: 'deploy_failed',
  app: 'blog',
  at: new Date('2026-12-11T10:00:00Z'),
}
const channel = (kind: AlertChannel['kind'], url: string): AlertChannel => ({
  id: 'c1',
  kind,
  name: 'Mine',
  url,
  kinds: ['deploy_failed'],
  enabled: true,
})

describe('channelRequest', () => {
  it('sends ntfy the body with the title as a header', () => {
    const request = channelRequest(channel('ntfy', 'https://ntfy.sh/t'), {
      ...alert,
      title: 'café: down',
    })
    expect(request.body).toBe('The build failed.')
    expect(request.headers.Title).toBe('caf: down')
  })
  it('sends Discord and Slack one text message', () => {
    const discord = JSON.parse(
      channelRequest(channel('discord', 'https://discord.com/x'), alert).body,
    )
    expect(discord.content).toBe('blog: deploy #4 failed\nThe build failed.')
    const slack = JSON.parse(
      channelRequest(channel('slack', 'https://hooks.slack.com/x'), alert).body,
    )
    expect(slack.text).toBe('blog: deploy #4 failed\nThe build failed.')
  })
  it('sends a plain webhook every field', () => {
    const body = JSON.parse(channelRequest(channel('webhook', 'https://example.com'), alert).body)
    expect(body).toEqual({
      title: alert.title,
      body: alert.body,
      kind: 'deploy_failed',
      app: 'blog',
      at: '2026-12-11T10:00:00.000Z',
    })
  })
})

describe('internalAddress', () => {
  it('lets channels reach the internet and the home network', async () => {
    expect(await internalAddress('https://ntfy.sh/my-topic')).toBeNull()
    expect(await internalAddress('http://192.168.1.20:8080/alerts')).toBeNull()
    expect(await internalAddress('http://10.0.0.5/hook')).toBeNull()
  })

  it('refuses Hangar itself, bare container names and the metadata address', async () => {
    for (const url of [
      'http://127.0.0.1:3000/api',
      'http://localhost/hook',
      'http://postgres:5432/',
      'http://traefik:8080/api',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]/',
      'http://0.0.0.0/',
    ]) {
      expect(await internalAddress(url), url).not.toBeNull()
    }
  })
})
