// A queued job as Kubernetes runs it (D90), under the same rules as apps: never privileged, no
// runtime socket, and no folder of the computer's except the job's own.
export const NAMESPACE = 'hangar-jobs'
export const GRACE_SECONDS = 10
export const CHARTER_TAINT = 'hangar.dev/charter'

export interface ManifestJob {
  id: string
  attempts: number
  image: string
  command: string
  cores: number
  memoryGb: number
  gpu: boolean
}

export const kubeJobName = (job: { id: string; attempts: number }) =>
  `job-${job.id.replaceAll('-', '').slice(-12)}-${job.attempts}`

export function jobManifest(job: ManifestJob, node: string) {
  const amounts = {
    cpu: `${Math.round(job.cores * 1000)}m`,
    memory: `${Math.round(job.memoryGb * 1024)}Mi`,
  }
  return {
    apiVersion: 'batch/v1',
    kind: 'Job',
    metadata: {
      name: kubeJobName(job),
      namespace: NAMESPACE,
      labels: { 'hangar.dev/job': job.id },
    },
    spec: {
      backoffLimit: 0,
      template: {
        metadata: { labels: { 'hangar.dev/job': job.id } },
        spec: {
          restartPolicy: 'Never',
          automountServiceAccountToken: false,
          enableServiceLinks: false,
          terminationGracePeriodSeconds: GRACE_SECONDS,
          nodeSelector: { 'kubernetes.io/hostname': node },
          tolerations: [{ key: CHARTER_TAINT, operator: 'Exists', effect: 'NoSchedule' }],
          ...(job.gpu ? { runtimeClassName: 'nvidia' } : {}),
          containers: [
            {
              name: 'job',
              image: job.image,
              ...(job.command ? { command: ['sh', '-c', job.command] } : {}),
              // One job at a time per computer, so a GPU job gets the whole card.
              env: job.gpu
                ? [
                    { name: 'NVIDIA_VISIBLE_DEVICES', value: 'all' },
                    { name: 'NVIDIA_DRIVER_CAPABILITIES', value: 'compute,utility' },
                  ]
                : [],
              resources: { requests: amounts, limits: amounts },
              securityContext: {
                privileged: false,
                allowPrivilegeEscalation: false,
                capabilities: { drop: ['NET_RAW', 'MKNOD', 'AUDIT_WRITE', 'SETFCAP'] },
                seccompProfile: { type: 'RuntimeDefault' },
              },
              volumeMounts: [{ name: 'data', mountPath: '/data' }],
            },
          ],
          volumes: [
            {
              name: 'data',
              hostPath: { path: `/var/lib/hangar-jobs/${job.id}`, type: 'DirectoryOrCreate' },
            },
          ],
        },
      },
    },
  }
}
