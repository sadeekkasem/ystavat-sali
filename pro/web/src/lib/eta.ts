import type { PublicQueue } from './types'

export interface Plan {
  /** estimated minutes until each waiting ticket (by number) is called; null = no barber can take it now */
  eta: Map<number, number | null>
  /** wait for a new customer who accepts any barber */
  newWait: number | null
  /** wait for a new customer who asks for a specific barber */
  barberWait: Map<string, number | null>
}

/**
 * Greedy simulation of the queue: each waiting customer goes to the eligible
 * on-duty barber who becomes free first. Uses the server clock from the payload
 * so a wrong phone clock does not distort the estimate.
 */
export function plan(q: PublicQueue): Plan {
  const serverNow = Date.parse(q.now)
  const now = Number.isFinite(serverNow) ? serverNow : Date.now()
  const active = q.barbers.filter((b) => b.on_duty)
  const free = new Map<string, number>()
  for (const b of active) {
    let f = 0
    if (b.num != null && b.started_at && b.minutes) {
      f = Math.max(1, (Date.parse(b.started_at) + b.minutes * b.speed * 60000 - now) / 60000)
    }
    free.set(b.id, f)
  }
  const eta = new Map<number, number | null>()
  for (const w of q.waiting) {
    const cands = active.filter((b) => !w.barber || w.barber === b.id)
    if (!cands.length) {
      eta.set(w.num, null)
      continue
    }
    let best = cands[0]
    for (const b of cands) if ((free.get(b.id) ?? 0) < (free.get(best.id) ?? 0)) best = b
    const start = free.get(best.id) ?? 0
    eta.set(w.num, Math.round(start))
    free.set(best.id, start + w.minutes * best.speed)
  }
  const values = [...free.values()]
  const barberWait = new Map<string, number | null>()
  for (const b of q.barbers) barberWait.set(b.id, b.on_duty ? Math.round(free.get(b.id) ?? 0) : null)
  return { eta, newWait: values.length ? Math.round(Math.min(...values)) : null, barberWait }
}
