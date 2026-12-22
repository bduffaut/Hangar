import { TERMINAL_FILE_MAX, TERMINAL_FILE_PIECE, type TerminalMessage } from '@hangar/shared'
import { describe, expect, it } from 'vitest'
import { fileName, pastedFiles, sendFile } from './terminal-files.ts'

const png = (name = 'image.png', size = 10) =>
  new File([new Uint8Array(size).fill(7)], name, { type: 'image/png' })
const clipboard = (files: File[], text = '') =>
  ({ files, getData: () => text }) as unknown as DataTransfer

describe('pasted files', () => {
  it('takes a picture, and a file copied with its name beside it', () => {
    expect(pastedFiles(clipboard([png()]))).toHaveLength(1)
    expect(pastedFiles(clipboard([png('a.png'), png('b.png')], 'a.png\nb.png'))).toHaveLength(2)
  })

  it('leaves text as text when a document adds a picture of it', () => {
    expect(pastedFiles(clipboard([png()], 'some words'))).toEqual([])
    expect(pastedFiles(clipboard([], 'some words'))).toEqual([])
    expect(pastedFiles(null)).toEqual([])
  })

  it('gives a picture the ending programs look for', () => {
    expect(fileName({ name: 'image', type: 'image/png' })).toBe('image.png')
    expect(fileName({ name: 'IMG_1.HEIC', type: 'image/png' })).toBe('IMG_1.png')
    expect(fileName({ name: 'a.JPEG', type: 'image/jpeg' })).toBe('a.JPEG')
    expect(fileName({ name: '', type: '' })).toBe('file')
    expect(fileName({ name: 'notes.txt', type: 'text/plain' })).toBe('notes.txt')
  })
})

/** The computer's end: answers each message as the agent does. */
function wire(answer: (m: TerminalMessage, received: number) => object | null) {
  const events = new EventTarget()
  const pieces: string[] = []
  let received = 0
  let ahead = 0
  let mostAhead = 0
  return {
    pieces,
    mostAhead: () => mostAhead,
    drop: () => events.dispatchEvent(new Event('close')),
    addEventListener: events.addEventListener.bind(events) as WebSocket['addEventListener'],
    removeEventListener: events.removeEventListener.bind(
      events,
    ) as WebSocket['removeEventListener'],
    send(data: unknown) {
      const message = JSON.parse(String(data)) as TerminalMessage
      if (message.type === 'file-data') {
        pieces.push(message.data)
        mostAhead = Math.max(mostAhead, ++ahead)
      }
      setTimeout(() => {
        if (message.type === 'file-data') {
          received += atob(message.data).length
          ahead--
        }
        const reply = answer(message, received)
        if (reply)
          events.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(reply) }))
      })
    },
  }
}

describe('sending a file', () => {
  it('sends pieces as the computer takes them, and gives its path', async () => {
    const size = TERMINAL_FILE_PIECE * 9 + 5
    const socket = wire((m, received) => ({
      type: 'file',
      id: (m as { id: number }).id,
      received,
      ...(received === size ? { path: '/home/ben/.hangar/files/a.png' } : {}),
    }))
    const parts: number[] = []
    const path = await sendFile(socket, png('a.png', size), (p) => parts.push(p))
    expect(path).toBe('/home/ben/.hangar/files/a.png')
    expect(socket.pieces).toHaveLength(10)
    expect(socket.mostAhead()).toBeLessThanOrEqual(4)
    expect(parts.at(-1)).toBe(1)
  })

  it('says why when the computer cannot save it, or goes away', async () => {
    const full = wire((m) => ({
      type: 'file',
      id: (m as { id: number }).id,
      error: 'No space left on device',
    }))
    await expect(sendFile(full, png())).rejects.toThrow('No space left on device')

    const gone = wire(() => null)
    const sending = sendFile(gone, png())
    setTimeout(() => gone.drop(), 5)
    await expect(sending).rejects.toThrow('connection dropped')
  })

  it('refuses an empty or a huge file before sending anything', async () => {
    const socket = wire(() => null)
    await expect(sendFile(socket, png('a.png', 0))).rejects.toThrow('empty')
    const huge = Object.defineProperty(png(), 'size', { value: TERMINAL_FILE_MAX + 1 })
    await expect(sendFile(socket, huge)).rejects.toThrow('up to 25 MB')
    expect(socket.pieces).toEqual([])
  })
})
