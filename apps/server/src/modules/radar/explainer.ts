// Explain (D82): asks a language model to put one finding in plain words. The model only explains;
// fixes stay the code's, so a model can never change the server. It gets the finding as Radar
// wrote it, which names env vars but never their values. Providers are reached over plain HTTP so
// Hangar needs no SDK for each: Ollama on the home network, Anthropic, or OpenAI (or anything that
// speaks its chat API).
import type { RadarSettings } from './settings.ts'

export interface ExplainInput {
  title: string
  detail: string
  steps: string[]
  appName: string | null
}

const SYSTEM = [
  'You help someone who runs a home server with Hangar, a small self-hosting platform. A security check found the problem below.',
  'Explain in plain words, for someone who is not a security expert: what it means, how likely it is to matter for a home server, and what the steps do.',
  'Do not invent other steps that change the system, and never ask for passwords or keys. Keep it under 200 words. No headings.',
].join(' ')

export function explainPrompt(f: ExplainInput): string {
  return [
    `Finding: ${f.title}`,
    f.appName ? `App: ${f.appName}` : 'About: the computer itself',
    `Details: ${f.detail}`,
    f.steps.length
      ? `Suggested steps:\n${f.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
      : 'Hangar can fix this itself.',
  ].join('\n')
}

export type Explainer = (input: ExplainInput) => Promise<string>

export class ExplainerError extends Error {}

const TIMEOUT_MS = 60_000

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new ExplainerError(`Could not reach ${new URL(url).host}.`)
  }
  if (!response.ok) {
    throw new ExplainerError(
      response.status === 401 || response.status === 403
        ? "The model refused the API key. Check it in Security's settings."
        : `The model answered ${response.status}.`,
    )
  }
  return response.json()
}

/** Null when Explain is off or not set up yet. */
export function createExplainer(
  settings: RadarSettings['explainer'],
  apiKey: string | null,
): Explainer | null {
  const { provider, model, url } = settings
  if (provider === 'off' || !model) return null
  if (provider === 'ollama') {
    if (!url) return null
    return async (input) => {
      const data = (await post(
        new URL('/api/chat', url).toString(),
        {},
        {
          model,
          stream: false,
          messages: [
            { role: 'system', content: SYSTEM },
            { role: 'user', content: explainPrompt(input) },
          ],
        },
      )) as { message?: { content?: string } }
      return text(data.message?.content)
    }
  }
  if (!apiKey) return null
  if (provider === 'anthropic') {
    return async (input) => {
      const data = (await post(
        'https://api.anthropic.com/v1/messages',
        { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        {
          model,
          max_tokens: 1024,
          system: SYSTEM,
          messages: [{ role: 'user', content: explainPrompt(input) }],
        },
      )) as { stop_reason?: string; content?: { type: string; text?: string }[] }
      if (data.stop_reason === 'refusal')
        throw new ExplainerError('The model declined to explain this one.')
      return text(
        data.content
          ?.filter((b) => b.type === 'text')
          .map((b) => b.text ?? '')
          .join(''),
      )
    }
  }
  const base = url ?? 'https://api.openai.com/v1/'
  return async (input) => {
    const data = (await post(
      new URL('chat/completions', base.endsWith('/') ? base : `${base}/`).toString(),
      { authorization: `Bearer ${apiKey}` },
      {
        model,
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: explainPrompt(input) },
        ],
      },
    )) as { choices?: { message?: { content?: string } }[] }
    return text(data.choices?.[0]?.message?.content)
  }
}

function text(value: string | undefined): string {
  const t = (value ?? '').trim()
  if (!t) throw new ExplainerError('The model sent back an empty answer.')
  return t.slice(0, 4000)
}
