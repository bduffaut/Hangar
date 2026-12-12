import { describe, expect, it } from 'vitest'
import { parseProcNet, parseSshConfig, SSH_FILE_MARKER } from './host.ts'

// Lines as /proc/net/tcp and tcp6 write them (cut after the state column).
const TCP = `  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 00000000:0016 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 1 1
   1: 3500007F:0035 00000000:0000 0A 00000000:00000000 00:00000000 00000000   101        0 2 1
   2: 0100007F:1538 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 3 1
   3: 6401A8C0:0050 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 4 1
   4: 6401A8C0:0050 0201A8C0:D431 01 00000000:00000000 00:00000000 00000000     0        0 5 1`
const TCP6 = `  sl  local_address                         remote_address                        st
   0: 00000000000000000000000000000000:0016 00000000000000000000000000000000:0000 0A
   1: 00000000000000000000000001000000:0277 00000000000000000000000000000000:0000 0A
   2: 0000000000000000FFFF00006401A8C0:1F90 00000000000000000000000000000000:0000 0A`

describe('parseProcNet', () => {
  it('lists listening sockets, says which face every network, and leaves out this computer only', () => {
    expect(parseProcNet(`${TCP}\n${TCP6}`)).toEqual([
      { address: '::', port: 22, everywhere: true },
      { address: '0.0.0.0', port: 22, everywhere: true },
      { address: '192.168.1.100', port: 80, everywhere: false },
      { address: '192.168.1.100', port: 8080, everywhere: false },
    ])
  })

  it('reads nothing from text that is not /proc/net/tcp', () => {
    expect(parseProcNet('cat: can not open\n')).toEqual([])
  })
})

const files = (entries: Record<string, string>) =>
  Object.entries(entries)
    .map(([name, text]) => `${SSH_FILE_MARKER}${name}\n${text}`)
    .join('\n')

describe('parseSshConfig', () => {
  it('uses sshd defaults when nothing is set', () => {
    expect(parseSshConfig(files({ '/host/etc/ssh/sshd_config': '# nothing\nPort 22\n' }))).toEqual({
      permitRootLogin: 'prohibit-password',
      passwordAuthentication: true,
      keyboardInteractive: true,
    })
  })

  it('reads drop-in files where Include stands, and the first value wins', () => {
    const output = files({
      '/host/etc/ssh/sshd_config':
        'Include /etc/ssh/sshd_config.d/*.conf\nPasswordAuthentication yes\nPermitRootLogin yes\n',
      '/host/etc/ssh/sshd_config.d/50-cloud-init.conf': 'PasswordAuthentication no\n',
      '/host/etc/ssh/sshd_config.d/10-hardening.conf':
        'PermitRootLogin=no\nKbdInteractiveAuthentication no',
    })
    expect(parseSshConfig(output)).toEqual({
      permitRootLogin: 'no',
      passwordAuthentication: false,
      keyboardInteractive: false,
    })
  })

  it('ignores what follows a Match block and drop-ins never included', () => {
    const output = files({
      '/host/etc/ssh/sshd_config':
        'PermitRootLogin yes\nMatch User backup\n  PasswordAuthentication no\n',
      '/host/etc/ssh/sshd_config.d/x.conf': 'PermitRootLogin no\n',
    })
    expect(parseSshConfig(output)).toMatchObject({
      permitRootLogin: 'yes',
      passwordAuthentication: true,
    })
  })

  it('returns null without the main file', () => {
    expect(parseSshConfig('')).toBeNull()
  })
})
