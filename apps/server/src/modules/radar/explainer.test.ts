import { afterEach, describe, expect, it, vi } from 'vitest'
import { createExplainer, explainPrompt } from './explainer.ts'

const finding = {
  title: 'Wiki uses a weak password',
  detail: '`DB_PASSWORD` is short.',
  steps: ['Change it.'],
  appName: 'Wiki',
}

function answer(body: unknown, status = 200) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => vi.unstubAllGlobals())

describe('Explain', () => {
  it('is off until a provider and a model are set', () => {
    expect(createExplainer({ provider: 'off' }, null)).toBeNull()
    expect(createExplainer({ provider: 'anthropic' }, 'key')).toBeNull()
    expect(createExplainer({ provider: 'anthropic', model: 'm' }, null)).toBeNull()
    expect(createExplainer({ provider: 'ollama', model: 'm' }, null)).toBeNull()
  })

  it('sends the finding, never more', () => {
    expect(explainPrompt(finding)).toBe(
      'Finding: Wiki uses a weak password\nApp: Wiki\nDetails: `DB_PASSWORD` is short.\nSuggested steps:\n1. Change it.',
    )
  })

  it('asks Ollama', async () => {
    const fetch = answer({ message: { content: ' It means... ' } })
    const explain = createExplainer(
      { provider: 'ollama', model: 'llama', url: 'http://ollama:11434' },
      null,
    )!
    expect(await explain(finding)).toBe('It means...')
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe('http://ollama:11434/api/chat')
  })

  it('asks Anthropic, and reads only the text', async () => {
    const fetch = answer({
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking', thinking: '' },
        { type: 'text', text: 'Plain words.' },
      ],
    })
    const explain = createExplainer({ provider: 'anthropic', model: 'some-model' }, 'sk-test')!
    expect(await explain(finding)).toBe('Plain words.')
    const [url, init] = fetch.mock.calls[0]! as unknown as [string, RequestInit]
    expect(url).toBe('https://api.anthropic.com/v1/messages')
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('sk-test')
    expect(JSON.parse(String(init.body))).toMatchObject({ model: 'some-model', max_tokens: 1024 })
  })

  it('asks an OpenAI-style API, and says plainly when the key is refused', async () => {
    answer({ choices: [{ message: { content: 'Ok.' } }] })
    expect(
      await createExplainer({ provider: 'openai', model: 'x', url: 'http://llm:8000/v1' }, 'k')!(
        finding,
      ),
    ).toBe('Ok.')
    answer({ error: 'no' }, 401)
    await expect(
      createExplainer({ provider: 'openai', model: 'x' }, 'k')!(finding),
    ).rejects.toThrow('refused the API key')
  })
})
