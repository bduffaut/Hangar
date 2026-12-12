// Names of Docker objects Hangar creates. Humans read these; code finds objects by label.

export function appContainerName(projectName: string, deploymentNumber: number): string {
  return `hangar-app-${projectName}-${deploymentNumber}`
}

/**
 * One copy of a deployment (D84): the first is the deployment's own container, the others add
 * `-r2`, `-r3`. A project name always ends in a letter or digit and a deployment number in a
 * digit, so a copy's name never equals another app's container.
 */
export function appCopyName(projectName: string, deploymentNumber: number, copy: number): string {
  const name = appContainerName(projectName, deploymentNumber)
  return copy <= 1 ? name : `${name}-r${copy}`
}

/** Which copy a container of the deployment is, from its name; null when it is not one. */
export function copyNumberOf(
  containerName: string,
  projectName: string,
  deploymentNumber: number,
): number | null {
  const base = appContainerName(projectName, deploymentNumber)
  if (containerName === base) return 1
  const match = containerName.startsWith(`${base}-r`)
    ? /^(\d+)$/.exec(containerName.slice(base.length + 2))
    : null
  return match ? Number(match[1]) : null
}

/**
 * The name other apps of the same account reach an app by, on their shared network: its own
 * name, so Zigbee2MQTT finds `mosquitto`. None for names starting with `hangar-`: Traefik and
 * core share that network, and an app called `hangar-core` must not answer for core.
 */
export function appAlias(projectName: string): string | null {
  return projectName.startsWith('hangar-') || projectName === 'hangar' ? null : projectName
}

/** The Docker network holding every app of one account. */
export function ownerNetworkName(ownerId: string): string {
  return `hangar-apps-${ownerId}`
}

/** The private network of one stack (D44): the app and its services, nothing else. */
export function stackNetworkName(projectId: string): string {
  return `hangar-stack-${projectId}`
}

/** A stack service's container, e.g. `hangar-svc-photos-database`. */
export function serviceContainerName(projectName: string, service: string): string {
  return `hangar-svc-${projectName}-${service}`
}

/** The BuildKit builder of one account. */
export function ownerBuilderName(ownerId: string): string {
  return `hangar-builder-${ownerId}`
}

/** The image repository holding every build of a project, e.g. `hangar/blog`. */
export function appImageRepository(projectName: string): string {
  return `hangar/${projectName}`
}

export function appImageRef(
  projectName: string,
  deploymentNumber: number,
  commitSha: string,
): string {
  return `${appImageRepository(projectName)}:${deploymentNumber}-${commitSha.slice(0, 7)}`
}
