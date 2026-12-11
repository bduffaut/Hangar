import { createReadStream, createWriteStream } from 'node:fs'
import { rm } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { Transform, type Readable } from 'node:stream'
import {
  APP_ARCHIVE_MAX_BYTES,
  APP_IMPORT_NAME_HEADER,
  APP_IMPORT_PASSPHRASE_HEADER,
  APP_IMPORT_PATH,
  archivePassphrase,
  contract,
} from '@hangar/shared'
import { z } from 'zod'
import { authenticate, type Http, parseInput, route } from '../../http/server.ts'
import { UserError } from '../../errors.ts'
import { ownedProject } from '../projects/service.ts'
import { exportApp, importApp, takeDownload, uploadPath } from './service.ts'

export function moveRoutes(http: Http) {
  const { ctx } = http

  route(http, contract.exportApp, async ({ auth, params, body }) =>
    exportApp(ctx, auth.user.id, await ownedProject(ctx, auth.user.id, params.id), body.passphrase),
  )

  // The file, once. Not in the contract: it answers with the file itself.
  http.app.get('/api/moves/:id', async (request, reply) => {
    const session = await authenticate(ctx, request, reply)
    const { id } = parseInput(z.object({ id: z.string().regex(/^[\w-]{10,64}$/) }), request.params)
    const download = await takeDownload(ctx, session.user.id, id)
    if (!download) {
      return reply.code(404).send({
        error: {
          code: 'not_found',
          message: 'This download link has expired. Export the app again.',
        },
      })
    }
    const stream = createReadStream(download.file)
    stream.once('close', () => void download.done())
    return reply
      .header('content-type', 'application/octet-stream')
      .header('content-disposition', `attachment; filename="${download.fileName}"`)
      .header('cache-control', 'no-store')
      .send(stream)
  })

  // The file from another Hangar, sent as the request's body and saved to disk as it arrives.
  http.app.register(async (scope) => {
    scope.addContentTypeParser('application/octet-stream', (_request, payload, done) =>
      done(null, payload),
    )
    scope.post(APP_IMPORT_PATH, async (request, reply) => {
      const session = await authenticate(ctx, request, reply)
      // Checked again by importApp, but first here, so a file is never written to disk for
      // someone who could not bring it in.
      if (session.user.role !== 'admin') {
        throw new UserError(
          403,
          'admin_only',
          'Only an admin can bring an app in from another Hangar.',
        )
      }
      const passphrase = parseInput(
        archivePassphrase,
        decodeHeader(request.headers[APP_IMPORT_PASSPHRASE_HEADER]),
      )
      const name = decodeHeader(request.headers[APP_IMPORT_NAME_HEADER]) || undefined
      const file = await uploadPath(ctx)
      try {
        let received = 0
        const limit = new Transform({
          transform(chunk: Buffer, _encoding, callback) {
            received += chunk.length
            if (received > APP_ARCHIVE_MAX_BYTES) {
              callback(new UserError(413, 'too_large', 'This file is larger than Hangar takes.'))
            } else callback(null, chunk)
          },
        })
        await pipeline(request.body as Readable, limit, createWriteStream(file, { mode: 0o600 }))
        return await importApp(ctx, session.user, file, passphrase, name)
      } finally {
        await rm(file, { force: true })
      }
    })
  })
}

/** Headers carry only ASCII, so the browser sends these encoded. */
function decodeHeader(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value
  if (!raw) return ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return ''
  }
}
