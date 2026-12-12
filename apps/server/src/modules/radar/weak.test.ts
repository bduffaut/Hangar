import { describe, expect, it } from 'vitest'
import { isSecretName, isWeakValue, weakSecrets } from './weak.ts'

describe('weak secrets', () => {
  it('knows which names hold a secret', () => {
    expect(isSecretName('POSTGRES_PASSWORD')).toBe(true)
    expect(isSecretName('API_KEY')).toBe(true)
    expect(isSecretName('GITHUB_TOKEN')).toBe(true)
    expect(isSecretName('POSTGRES_PASSWORD_FILE')).toBe(false)
    expect(isSecretName('POSTGRES_USER')).toBe(false)
    expect(isSecretName('TZ')).toBe(false)
  })

  it('finds short, common, repeated and sequential values', () => {
    for (const v of [
      'postgres',
      'changeme',
      'Password1',
      'admin!!',
      'aaaaaaaaaaaa',
      '12345678',
      'short',
    ]) {
      expect(isWeakValue('X', v), v).toBe(true)
    }
    expect(isWeakValue('ADMIN_TOKEN', 'admin_token')).toBe(true)
    expect(isWeakValue('X', 'k3#Vq9!mZr2Lw8xT')).toBe(false)
    expect(isWeakValue('X', '')).toBe(false)
  })

  it('names the variables, including a password inside a connection address', () => {
    expect(
      weakSecrets({
        POSTGRES_PASSWORD: 'postgres',
        DATABASE_URL: 'postgres://app:changeme@db:5432/app',
        REDIS_URL: 'redis://cache:6379',
        SESSION_SECRET: 'Wq8v1sJm0b3Xr9Kp2Lz7',
        TZ: 'Europe/Paris',
      }),
    ).toEqual(['DATABASE_URL', 'POSTGRES_PASSWORD'])
  })
})
