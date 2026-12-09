import type { DeploymentView, LogLineView } from '@hangar/shared'

// A deployment as the sequence of steps it went through, with how long each took. The steps and
// their order come from the pipeline (apps/server/src/worker/pipeline.ts); where each begins is
// read from the lines Hangar itself writes to the log, so the timings are the real ones.

export type StepKey = 'queue' | 'source' | 'build' | 'start' | 'switch'
export type StepState = 'done' | 'active' | 'failed' | 'waiting' | 'skipped'

export interface DeployStep {
  key: StepKey
  label: string
  state: StepState
  /** Epoch ms; null when the step has not begun. */
  startedAt: number | null
  endedAt: number | null
  /** The first log line of the step, to jump to it. */
  seq: number | null
}

/** The system line that begins each step. The source step begins when the deployment starts. */
const MARKERS: { key: StepKey; test: RegExp }[] = [
  { key: 'build', test: /^(Found a Dockerfile|No Dockerfile found|Env vars changed)/ },
  {
    key: 'start',
    test: /^(Starting the app|Stopping the running version first|Rolling back to the image)/,
  },
  { key: 'switch', test: /^(Switching traffic|Deployment #\d+ is live)/ },
]

export function deploySteps(
  d: DeploymentView,
  lines: LogLineView[],
  options: { image: boolean; now: number },
): DeployStep[] {
  const rollback = d.trigger === 'rollback'
  const keys: StepKey[] = rollback
    ? ['queue', 'start', 'switch']
    : options.image
      ? ['queue', 'source', 'start', 'switch']
      : ['queue', 'source', 'build', 'start', 'switch']
  const labels: Record<StepKey, string> = {
    queue: 'Waiting its turn',
    source: options.image ? 'Downloading the image' : 'Fetching the code',
    build: 'Building',
    start: 'Starting and checking',
    switch: 'Going live',
  }

  const begins = new Map<StepKey, { at: number; seq: number | null }>()
  begins.set('queue', { at: Date.parse(d.createdAt), seq: null })
  if (d.startedAt && !rollback) {
    begins.set('source', { at: Date.parse(d.startedAt), seq: lines[0]?.seq ?? null })
  }
  for (const line of lines) {
    if (line.stream !== 'system') continue
    const marker = MARKERS.find((m) => m.test.test(line.line))
    if (marker && keys.includes(marker.key) && !begins.has(marker.key)) {
      begins.set(marker.key, { at: Date.parse(line.ts), seq: line.seq })
    }
  }
  // Without its marker line (an old log, a Dockerfile build that printed nothing), the build
  // still begins somewhere: right after the code was fetched, which is a "Commit:" line.
  if (keys.includes('build') && !begins.has('build')) {
    const commit = lines.find((l) => l.stream === 'system' && l.line.startsWith('Commit: '))
    const next = commit ? lines.find((l) => l.seq > commit.seq) : undefined
    if (next) begins.set('build', { at: Date.parse(next.ts), seq: next.seq })
  }
  if (rollback && d.startedAt && !begins.has('start')) {
    begins.set('start', { at: Date.parse(d.startedAt), seq: lines[0]?.seq ?? null })
  }
  if (!begins.has('start') && d.deployingAt) {
    begins.set('start', { at: Date.parse(d.deployingAt), seq: null })
  }

  const finished = d.finishedAt ? Date.parse(d.finishedAt) : null
  const ended = d.status === 'ready' || d.status === 'failed' || d.status === 'cancelled'
  // The step a deployment is in is the last one that began.
  const lastBegun = keys.reduce((last, key, i) => (begins.has(key) ? i : last), 0)
  return keys.map((key, i) => {
    const begin = begins.get(key) ?? null
    const nextBegin = keys.slice(i + 1).find((k) => begins.has(k))
    const endedAt = nextBegin
      ? begins.get(nextBegin)!.at
      : begin
        ? (finished ?? (ended ? null : options.now))
        : null
    let state: StepState
    if (i < lastBegun) state = 'done'
    else if (i === lastBegun) {
      state =
        d.status === 'ready'
          ? 'done'
          : d.status === 'failed'
            ? 'failed'
            : d.status === 'cancelled'
              ? 'skipped'
              : 'active'
    } else state = ended ? 'skipped' : 'waiting'
    // A successful deploy went through every step, even one whose marker it did not print.
    if (d.status === 'ready' && state === 'skipped') state = 'done'
    return {
      key,
      label: labels[key],
      state,
      startedAt: begin?.at ?? null,
      endedAt: begin ? endedAt : null,
      seq: begin?.seq ?? null,
    }
  })
}
