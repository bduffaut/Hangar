// The numbers the watch turns counts into (D101): how dangerous an address looks, how alert to be,
// and how safe this Hangar is. Pure, so the page can explain each and tests can pin them.
import {
  type Alertness,
  ATTACK_KIND_IDS,
  ATTACK_KINDS,
  type AttackKind,
  AUTO_BLOCK_SCORE,
  type RadarSeverity,
} from '@hangar/shared'

export interface Behaviour {
  kinds: Partial<Record<AttackKind, number>>
  attacks: number
  refused: number
  errors: number
}

/** 0 to 100. Each kind of attack counts up to three times; being refused a lot adds a little. */
export function dangerScore(b: Behaviour): number {
  let score = 0
  for (const kind of ATTACK_KIND_IDS)
    score += ATTACK_KINDS[kind].points * Math.min(3, b.kinds[kind] ?? 0)
  score += Math.min(25, Math.floor(b.refused / 4))
  if (b.errors >= 60) score += 15
  return Math.min(100, score)
}

/** Whether Hangar blocks it by itself: a high score, from more than one or two odd requests. */
export const earnsBlock = (b: Behaviour) => b.attacks >= 3 && dangerScore(b) >= AUTO_BLOCK_SCORE

/** A day the first time, a week the second, then a month. */
export const blockHours = (times: number) => (times <= 1 ? 24 : times === 2 ? 168 : 720)

export function alertnessOf(hour: { attacks: number; attackers: number }): Alertness {
  if (hour.attacks === 0) return 'calm'
  if (hour.attacks >= 500 || hour.attackers >= 40) return 'attack'
  if (hour.attacks >= 60 || hour.attackers >= 8) return 'busy'
  return 'watchful'
}

const COST: Record<RadarSeverity, number> = { high: 25, medium: 10, low: 3 }

/** Points lost to open findings: at most 70, so there is always something left to win back. */
export const pointsLost = (severities: RadarSeverity[]) =>
  Math.min(
    70,
    severities.reduce((sum, s) => sum + COST[s], 0),
  )
