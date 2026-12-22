import { TERMINAL_FILE_MAX, TERMINAL_FILE_PIECE, terminalFileAnswer } from '@hangar/shared'
import type { TerminalMessage } from '@hangar/shared'

// Pictures and files for a program in a terminal (D99). The program runs on the computer, so it
// cannot see this device's clipboard: the file goes to the computer over the terminal's own
// connection, and its path is pasted, which is what a native terminal does with a dropped file.
// Claude Code attaches a pasted path that ends like a picture.

/** The pictures programs read; anything else a browser can show is turned into PNG. */
const PICTURES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
}

export const isPicture = (type: string) => type in PICTURES

/**
 * The files in a paste, when the paste is of files. Copying from a document can put a picture of the
 * text beside the text, and the text is what was meant; copying a file puts its name there.
 */
export function pastedFiles(data: Pick<DataTransfer, 'files' | 'getData'> | null): File[] {
  const files = [...(data?.files ?? [])]
  if (!data || !files.length) return []
  const names = new Set(files.map((f) => f.name))
  const lines = data
    .getData('text/plain')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  return lines.every((l) => names.has(l)) ? files : []
}

/** A name that ends as its kind says, since programs go by the ending. */
export function fileName(file: Pick<File, 'name' | 'type'>): string {
  const ending = PICTURES[file.type]
  const name = file.name || (ending ? 'image' : 'file')
  if (!ending || new RegExp(`\\.${ending === 'jpg' ? 'jpe?g' : ending}$`, 'i').test(name))
    return name
  return `${name.replace(/\.[a-z0-9]{1,5}$/i, '')}.${ending}`
}

/** An iPhone's HEIC photo, or another picture programs do not read, as PNG. */
async function readable(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || isPicture(file.type) || file.type.includes('svg')) {
    return file
  }
  try {
    const picture = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    canvas.width = picture.width
    canvas.height = picture.height
    canvas.getContext('2d')!.drawImage(picture, 0, 0)
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
    return blob ? new File([blob], file.name, { type: 'image/png' }) : file
  } catch {
    return file
  }
}

export function base64(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(text)
}

/** Pieces on their way at once: enough to fill the connection, never enough to flood it. */
const AHEAD = 4
const ANSWER_WITHIN = 30_000

type Wire = Pick<WebSocket, 'send' | 'addEventListener' | 'removeEventListener'>
let nextId = 1

/** Sends a file to the computer and resolves with its path there. */
export async function sendFile(
  socket: Wire,
  original: File,
  onProgress: (part: number) => void = () => {},
): Promise<string> {
  const file = await readable(original)
  if (!file.size) throw new Error('That file is empty.')
  if (file.size > TERMINAL_FILE_MAX) {
    throw new Error(
      `That file is too large. The terminal takes files up to ${TERMINAL_FILE_MAX / 1024 / 1024} MB.`,
    )
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const id = nextId++
  const say = (message: TerminalMessage) => socket.send(JSON.stringify(message))

  return new Promise<string>((resolve, reject) => {
    let sent = 0
    let timer: ReturnType<typeof setTimeout>
    const done = () => {
      clearTimeout(timer)
      socket.removeEventListener('message', onMessage as EventListener)
      socket.removeEventListener('close', onClose)
    }
    const fail = (message: string) => {
      done()
      reject(new Error(message))
    }
    const wait = () => {
      clearTimeout(timer)
      timer = setTimeout(() => fail('The computer did not answer. Try again.'), ANSWER_WITHIN)
    }
    const onClose = () => fail('The connection dropped before the file arrived. Try again.')
    const onMessage = (event: MessageEvent) => {
      if (typeof event.data !== 'string') return
      let read: unknown
      try {
        read = JSON.parse(event.data)
      } catch {
        return
      }
      const answer = terminalFileAnswer.safeParse(read)
      if (!answer.success || answer.data.id !== id) return
      const { path, error, received = 0 } = answer.data
      if (error) return fail(`The computer could not save it: ${error}`)
      onProgress(received / bytes.length)
      if (path) {
        done()
        return resolve(path)
      }
      wait()
      while (sent < bytes.length && sent < received + AHEAD * TERMINAL_FILE_PIECE) {
        const piece = bytes.subarray(sent, sent + TERMINAL_FILE_PIECE)
        say({ type: 'file-data', id, data: base64(piece) })
        sent += piece.length
      }
    }
    socket.addEventListener('message', onMessage as EventListener)
    socket.addEventListener('close', onClose)
    wait()
    say({ type: 'file-start', id, name: fileName(file).slice(-200), size: bytes.length })
  })
}
