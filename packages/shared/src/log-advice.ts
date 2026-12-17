// Known log lines (D96): a warning an app prints that Hangar recognises, what it means in plain
// words, and the change that fixes it. The server applies a fix only from this list, by its id,
// so the dashboard can never ask it to set anything else.

export interface LogAdvice {
  id: string
  /** Matches the line, colours and timestamps stripped. */
  pattern: RegExp
  title: string
  meaning: string
  fix: {
    /** Variables the fix adds to the app's environment, then deploys. */
    env: Record<string, string>
    label: string
    /** What pressing it changes, shown before anything happens. */
    effect: string
    /** The same change by hand, for Do it yourself. */
    manual: string
  } | null
}

export const LOG_ADVICE: readonly LogAdvice[] = [
  {
    id: 'nuxt-trust-proxy',
    pattern: /NUXT_TRUST_PROXY is off/i,
    title: "The app doesn't trust Hangar's proxy",
    meaning:
      'Every address Hangar gives a web app goes through its proxy, so the app sees the proxy instead of each visitor: their address, and that the page was opened with https. Turning on NUXT_TRUST_PROXY makes it read both from the proxy.',
    fix: {
      env: { NUXT_TRUST_PROXY: 'true' },
      label: 'Turn on NUXT_TRUST_PROXY',
      effect:
        "Adds NUXT_TRUST_PROXY=true to this app's environment and deploys it. Nothing else changes. You can remove it again under Environment.",
      manual:
        'Open Environment, add NUXT_TRUST_PROXY with the value true, save, then press Deploy.',
    },
  },
]

export const logAdviceById = (id: string) => LOG_ADVICE.find((a) => a.id === id) ?? null

/** The advice for a log line, or null when Hangar does not know it. */
export const logAdviceFor = (line: string) => LOG_ADVICE.find((a) => a.pattern.test(line)) ?? null

/** A line that reads as a problem even on the normal output: [security], [warn] and the like. */
export const LOG_TAG_PROBLEM = /\[(security|warn|warning|error|fatal)\]/i
