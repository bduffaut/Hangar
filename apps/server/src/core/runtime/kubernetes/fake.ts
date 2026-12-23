// A stand-in for a cluster's API (D86): it keeps objects in memory and runs a Deployment's pods
// the moment it is told to, so the Kubernetes runtime meets the conformance suite in every test
// run. A real k3s runs the same suite when HANGAR_K8S_TESTS=1.
import { randomUUID } from 'node:crypto'
import { PassThrough } from 'node:stream'
import type { KubeApi, KubeResponse } from './api.ts'
import { kubeName } from './spec.ts'

type Obj = {
  metadata: {
    name: string
    uid?: string
    labels?: Record<string, string>
    annotations?: Record<string, string>
    creationTimestamp?: string
    ownerReferences?: { uid: string }[]
  }
  spec?: Record<string, unknown>
  status?: Record<string, unknown>
}

export interface FakeKube extends KubeApi {
  /** Every object of a kind, such as `deployments` or `networkpolicies`. */
  objects(resource: string): Obj[]
  /** Adds lines to a workload's pod output, as if it printed them. */
  print(workload: string, ...lines: string[]): void
  onExec(handler: (pod: string, command: string[]) => { exitCode: number; output: string }): void
  /** What metrics-server reports for a workload's pod; without it, metrics are missing. */
  setUsage(workload: string, usage: { cpu: string; memory: string }): void
  /** Every request made, as `METHOD path`. */
  readonly calls: string[]
}

const PATH =
  /^\/(?:api\/v1|apis\/[^/]+\/[^/]+)\/namespaces\/([^/]+)\/([a-z]+)(?:\/([^/]+))?(?:\/(log))?$/

function matches(labels: Record<string, string> | undefined, selector: string | null) {
  if (!selector) return true
  return selector.split(',').every((term) => {
    const [key, value] = term.split('=')
    return labels?.[key!] === value
  })
}

function mergePatch(target: unknown, patch: unknown): unknown {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch
  const base: Record<string, unknown> =
    target && typeof target === 'object' && !Array.isArray(target)
      ? { ...(target as Record<string, unknown>) }
      : {}
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete base[key]
    else base[key] = mergePatch(base[key], value)
  }
  return base
}

export function createFakeKube(): FakeKube {
  const store = new Map<string, Map<string, Obj>>()
  const output = new Map<string, string[]>()
  const followers = new Map<string, Set<PassThrough>>()
  const usage = new Map<string, { cpu: string; memory: string }>()
  const calls: string[] = []
  let execHandler = (_pod: string, _command: string[]) => ({ exitCode: 0, output: '' })
  let clock = 0

  const bucket = (resource: string) => {
    let map = store.get(resource)
    if (!map) store.set(resource, (map = new Map()))
    return map
  }
  const stamp = () => new Date(Date.UTC(2026, 0, 1) + ++clock * 1000).toISOString()

  function dropPod(name: string) {
    bucket('pods').delete(name)
    for (const stream of followers.get(name) ?? []) stream.end()
    followers.delete(name)
  }

  /** What a Deployment controller and a kubelet would do, at once. */
  function reconcile(deployment: Obj) {
    const spec = deployment.spec as {
      replicas?: number
      template: {
        metadata: { labels: Record<string, string>; annotations?: Record<string, string> }
      }
    }
    const template = JSON.stringify(spec.template)
    const pods = [...bucket('pods').values()].filter(
      (p) => p.metadata.ownerReferences?.[0]?.uid === deployment.metadata.uid,
    )
    for (const pod of pods) {
      if (pod.metadata.annotations?.template !== template) dropPod(pod.metadata.name)
    }
    const kept = [...bucket('pods').values()].filter(
      (p) => p.metadata.ownerReferences?.[0]?.uid === deployment.metadata.uid,
    )
    const want = spec.replicas ?? 1
    for (const pod of kept.slice(want)) dropPod(pod.metadata.name)
    for (let i = kept.length; i < want; i++) {
      const name = `${deployment.metadata.name}-${randomUUID().slice(0, 5)}`
      const now = stamp()
      bucket('pods').set(name, {
        metadata: {
          name,
          uid: randomUUID(),
          labels: { ...spec.template.metadata.labels },
          annotations: { template },
          creationTimestamp: now,
          ownerReferences: [{ uid: deployment.metadata.uid! }],
        },
        status: {
          phase: 'Running',
          containerStatuses: [
            { ready: true, restartCount: 0, state: { running: { startedAt: now } } },
          ],
        },
      })
      output.set(name, [])
    }
  }

  const podsOf = (workload: string) => {
    const deployment = bucket('deployments').get(kubeName(workload))
    return [...bucket('pods').values()].filter(
      (p) => p.metadata.ownerReferences?.[0]?.uid === deployment?.metadata.uid,
    )
  }

  const answer = (status: number, body: unknown = null): KubeResponse => ({
    status,
    body: structuredClone(body),
  })

  return {
    calls,
    async request(method, path, body, options) {
      calls.push(`${method} ${path}`)
      const url = new URL(path, 'https://cluster')
      const metrics = /^\/apis\/metrics\.k8s\.io\/v1beta1\/namespaces\/[^/]+\/pods\/([^/]+)$/.exec(
        url.pathname,
      )
      if (metrics) {
        const pod = bucket('pods').get(metrics[1]!)
        const found = [...usage.entries()].find(([w]) =>
          podsOf(w).some((p) => p.metadata.name === pod?.metadata.name),
        )
        return found
          ? answer(200, { containers: [{ name: 'main', usage: found[1] }] })
          : answer(404, { message: 'not found' })
      }
      const match = PATH.exec(url.pathname)
      if (!match) return answer(404, { message: `no such path ${url.pathname}` })
      const [, , resource, name, sub] = match
      const objects = bucket(resource!)

      if (sub === 'log') {
        const lines = output.get(name!)
        if (!lines) return answer(404, { message: 'no such pod' })
        // A restart here makes a new pod, so no container ever ran before the one in it.
        if (url.searchParams.get('previous') === 'true') {
          return answer(400, { message: 'previous terminated container not found' })
        }
        const tail = Number(url.searchParams.get('tailLines') ?? lines.length)
        return answer(
          200,
          lines
            .slice(-tail)
            .map((l) => `${l}\n`)
            .join(''),
        )
      }
      if (!name) {
        if (method === 'GET') {
          const selector = url.searchParams.get('labelSelector')
          return answer(200, {
            items: [...objects.values()].filter((o) => matches(o.metadata.labels, selector)),
          })
        }
        if (method === 'POST') {
          const object = structuredClone(body) as Obj
          if (objects.has(object.metadata.name)) return answer(409, { message: 'already exists' })
          object.metadata.uid = randomUUID()
          object.metadata.creationTimestamp = stamp()
          objects.set(object.metadata.name, object)
          if (resource === 'deployments') reconcile(object)
          return answer(201, object)
        }
        return answer(405)
      }
      const object = objects.get(name)
      if (!object) return answer(404, { message: `${resource} ${name} not found` })
      if (method === 'GET') return answer(200, object)
      if (method === 'PATCH') {
        if (!options?.patch) return answer(415)
        const patched = mergePatch(object, body) as Obj
        objects.set(name, patched)
        if (resource === 'deployments') reconcile(patched)
        return answer(200, patched)
      }
      if (method === 'DELETE') {
        objects.delete(name)
        if (resource === 'deployments') {
          for (const pod of [...bucket('pods').values()]) {
            if (pod.metadata.ownerReferences?.[0]?.uid === object.metadata.uid)
              dropPod(pod.metadata.name)
          }
        }
        return answer(200, { status: 'Success' })
      }
      return answer(405)
    },

    async stream(path, signal) {
      calls.push(`STREAM ${path}`)
      const url = new URL(path, 'https://cluster')
      const pod = /\/pods\/([^/]+)\/log$/.exec(url.pathname)?.[1]
      const lines = pod ? output.get(pod) : undefined
      if (!pod || !lines) throw Object.assign(new Error('no such pod'), { statusCode: 404 })
      const stream = new PassThrough()
      const tail = Number(url.searchParams.get('tailLines') ?? lines.length)
      const backlog = lines.slice(-tail)
      if (backlog.length) stream.write(backlog.map((l) => `${l}\n`).join(''))
      const set = followers.get(pod) ?? new Set()
      set.add(stream)
      followers.set(pod, set)
      signal.addEventListener(
        'abort',
        () => {
          set.delete(stream)
          stream.end()
        },
        { once: true },
      )
      return stream
    },

    async exec(_namespace, pod, command) {
      calls.push(`EXEC ${pod}`)
      return execHandler(pod, command)
    },

    objects: (resource) => structuredClone([...bucket(resource).values()]),
    print(workload, ...lines) {
      for (const pod of podsOf(workload)) {
        output.get(pod.metadata.name)?.push(...lines)
        for (const stream of followers.get(pod.metadata.name) ?? []) {
          stream.write(lines.map((l) => `${l}\n`).join(''))
        }
      }
    },
    onExec(handler) {
      execHandler = handler
    },
    setUsage(workload, value) {
      usage.set(workload, value)
    },
  }
}
