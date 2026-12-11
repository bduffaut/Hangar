import { describe, expect, it } from 'vitest'
import { addressOf, buildMessage, encodeHeader } from './smtp.ts'

const config = {
  host: 'smtp.example.com',
  port: 587,
  security: 'starttls' as const,
  username: null,
  password: null,
  from: 'Hangar <hangar@example.com>',
}

describe('smtp', () => {
  it('reads the address out of a mailbox', () => {
    expect(addressOf('Hangar <hangar@example.com>')).toBe('hangar@example.com')
    expect(addressOf(' ben@example.com ')).toBe('ben@example.com')
  })

  it('encodes headers that are not plain ASCII, and never lets a newline through', () => {
    expect(encodeHeader('blog is down')).toBe('blog is down')
    expect(encodeHeader('a\r\nBcc: x@y.z')).toBe('a Bcc: x@y.z')
    expect(encodeHeader('Résumé')).toBe(`=?UTF-8?B?${Buffer.from('Résumé').toString('base64')}?=`)
  })

  it('builds a plain text message with a base64 body', () => {
    const message = buildMessage(
      config,
      { to: ['ben@example.com'], subject: 'blog is down', text: 'line one\n.\nline three' },
      new Date('2026-12-11T10:00:00Z'),
    )
    const [head, body] = message.split('\r\n\r\n') as [string, string]
    expect(head).toContain('From: Hangar <hangar@example.com>')
    expect(head).toContain('To: ben@example.com')
    expect(head).toContain('Subject: blog is down')
    expect(head).toContain('Date: Fri, 11 Dec 2026 10:00:00 +0000')
    expect(head).toMatch(/Message-ID: <[0-9a-f-]+@example\.com>/)
    expect(Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString()).toBe(
      'line one\r\n.\r\nline three',
    )
  })
})
