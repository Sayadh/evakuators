/**
 * When a pre-order's job is planned: one day, or a span of days. Mirrors
 * `scheduleSchema` / `MAX_SCHEDULE_DAYS` in backend
 * `live-dispatch/pre-orders/pre-orders.ts`, which stays the authority.
 */
export const MAX_SCHEDULE_DAYS = 31

export interface PreOrderScheduleState {
  span: 'day' | 'range'
  /** `YYYY-MM-DD`, '' while not chosen */
  from: string
  to: string
}

export const blankPreOrderSchedule = (): PreOrderScheduleState => ({ span: 'day', from: '', to: '' })

const DAY_MS = 86_400_000
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)

/** What is wrong with the chosen days, or null; `today` is the Yerevan day key */
export function preOrderScheduleProblem(state: PreOrderScheduleState, today: string): string | null {
  if (!state.from) return state.span === 'day' ? 'Ընտրեք օրը' : 'Ընտրեք առաջին օրը'
  if (state.from < today) return 'Օրը արդեն անցել է․ ընտրեք այսօր կամ ավելի ուշ'
  if (state.span === 'day') return null
  if (!state.to) return 'Ընտրեք վերջին օրը'
  if (state.to < state.from) return 'Վերջին օրը չի կարող լինել առաջինից առաջ'
  if (daysBetween(state.from, state.to) >= MAX_SCHEDULE_DAYS) return `Միջակայքը՝ առավելագույնը ${MAX_SCHEDULE_DAYS} օր`
  return null
}

/** The body's `schedule`: a single day is a span of one */
export function preOrderScheduleBody(state: PreOrderScheduleState): { from: string; to: string } {
  return { from: state.from, to: state.span === 'day' ? state.from : state.to }
}
