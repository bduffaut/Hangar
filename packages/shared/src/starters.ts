import { z } from 'zod'

// Starter templates (D72): Hangar makes a new repository in the person's own GitHub with a small
// working app in it, then deploys it. Each one builds from its own Dockerfile, so nothing depends
// on detection, and answers on the PORT Hangar gives it.

export const STARTER_IDS = ['node', 'python', 'go', 'static'] as const
export type StarterId = (typeof STARTER_IDS)[number]

export interface StarterInfo {
  id: StarterId
  name: string
  /** One line on what it is and what it uses. */
  summary: string
  /** A short mark for its tile: two or three letters. */
  mark: string
}

export const STARTERS: readonly StarterInfo[] = [
  {
    id: 'node',
    name: 'Node.js',
    summary: 'A small web server on Node 22, no packages.',
    mark: 'JS',
  },
  {
    id: 'python',
    name: 'Python',
    summary: 'Flask behind Gunicorn, on Python 3.13.',
    mark: 'Py',
  },
  { id: 'go', name: 'Go', summary: 'One file of net/http, built into a tiny image.', mark: 'Go' },
  {
    id: 'static',
    name: 'Static site',
    summary: 'HTML and CSS, served by Caddy.',
    mark: '</>',
  },
]

/** GitHub's own rule for a repository's name. */
export const REPO_NAME_PATTERN = /^[A-Za-z0-9._-]{1,100}$/

export const createStarterInput = z.object({
  starter: z.enum(STARTER_IDS),
  repoName: z
    .string()
    .trim()
    .regex(REPO_NAME_PATTERN, {
      error: 'Use letters, numbers, dots, dashes, and underscores, like my-site.',
    })
    .refine((name) => name !== '.' && name !== '..', { error: 'Choose another name.' }),
  private: z.boolean(),
})
export type CreateStarterInput = z.infer<typeof createStarterInput>
