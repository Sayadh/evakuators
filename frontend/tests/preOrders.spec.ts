import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { formatDayRange } from '~/utils/formatters'
import { blankOrderForm, buildPreOrderBody, preOrderFormProblem, type OrderFormState } from '~/utils/orderForm'
import { MAX_SCHEDULE_DAYS, preOrderScheduleBody, preOrderScheduleProblem, type PreOrderScheduleState } from '~/utils/preOrderSchedule'
import { preOrderRequirementChips, preOrderStateLabel, preOrderVehicle } from '~/utils/preOrders'

const filled = () => ({
  ...blankOrderForm(),
  pickupAddress: 'Վորտեքս',
  destinationAddress: 'Աբովյան',
  make: 'Toyota',
  weightKg: '1600',
  problemDescription: '  Ռոլիկներ պետք են  ',
  wheelsRoll: false as const,
  wheelSkatesCount: '4' as const,
})

const TODAY = '2026-12-06'
const DAY: PreOrderScheduleState = { span: 'day', from: '2026-12-10', to: '' }
const build = (form: OrderFormState, schedule = DAY) => buildPreOrderBody(form, schedule, TODAY)

describe('pre-order schedule', () => {
  it('allows the same longest span as the backend schema', () => {
    const backend = readFileSync(fileURLToPath(new URL('../../backend/src/live-dispatch/pre-orders/pre-orders.ts', import.meta.url)), 'utf8')
    expect(backend).toContain(`MAX_SCHEDULE_DAYS = ${MAX_SCHEDULE_DAYS}`)
  })

  const problem = (state: Partial<PreOrderScheduleState>) => preOrderScheduleProblem({ ...DAY, ...state }, TODAY)

  it('sends one day as a span of one, and a span as chosen', () => {
    expect(preOrderScheduleBody({ span: 'day', from: '2026-12-10', to: '2026-12-20' })).toEqual({ from: '2026-12-10', to: '2026-12-10' })
    expect(preOrderScheduleBody({ span: 'range', from: '2026-12-10', to: '2026-12-14' })).toEqual({ from: '2026-12-10', to: '2026-12-14' })
  })

  it('requires the day(s), never in the past, a span in order and at most 31 days', () => {
    expect(problem({})).toBeNull()
    expect(problem({ from: TODAY })).toBeNull()
    expect(problem({ from: '' })).toMatch(/Ընտրեք օրը/)
    expect(problem({ from: '2026-12-05' })).toMatch(/անցել/)
    expect(problem({ span: 'range', to: '' })).toMatch(/վերջին օրը/)
    expect(problem({ span: 'range', to: '2026-12-09' })).toMatch(/առաջինից առաջ/)
    expect(problem({ span: 'range', to: '2027-01-09' })).toBeNull() // 31 days, counting both ends
    expect(problem({ span: 'range', to: '2027-01-10' })).toMatch(/31 օր/)
  })

  it('the form refuses to build without a day', () => {
    expect(build(filled(), { span: 'day', from: '', to: '' }).ok).toBe(false)
    const built = build(filled())
    expect(built.ok && built.body.schedule).toEqual({ from: '2026-12-10', to: '2026-12-10' })
  })

  it('reads as one day, a span inside a month, or across months', () => {
    expect(formatDayRange('2026-12-10', '2026-12-10')).toBe('10 դեկտեմբերի')
    expect(formatDayRange('2026-12-10', '2026-12-14')).toBe('10–14 դեկտեմբերի')
    expect(formatDayRange('2026-12-30', '2027-01-02')).toBe('30 դեկտեմբերի – 2 հունվարի')
    expect(formatDayRange('2026-12-10', '2026-12-14', 'ru')).toBe('10–14 декабря')
  })
})

describe('pre-order form (shared OrderFormState)', () => {
  it('needs no phone, and never sends plate, price or referrer', () => {
    const built = build({ ...filled(), plate: '01AA001', pricingMode: 'FIXED', quotedPriceAmd: '9000', referrerDriverId: 3 })
    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.body).toMatchObject({
      pickup: { address: 'Վորտեքս', latitude: null, precision: null },
      destination: { address: 'Աբովյան' },
      vehicle: { make: 'Toyota', model: null, weightKg: 1600 },
      requirements: { wheelsRoll: false, needsWheelSkates: true, wheelSkatesCount: 4 },
      comment: 'Ռոլիկներ պետք են',
      customerPhone: null,
    })
    expect(JSON.stringify(built.body)).not.toMatch(/01AA001|pricing|referrer|plate|deadline/)
  })

  it('normalises an optional phone and rejects a wrong one', () => {
    const ok = build({ ...filled(), customerPhone: '091 00 00 01' })
    expect(ok.ok && ok.body.customerPhone).toBe('+37491000001')
    expect(preOrderFormProblem({ ...filled(), customerPhone: '12' })).toMatch(/հեռախոսը սխալ/)
  })

  it('same address, precision and weight rules as an order', () => {
    expect(preOrderFormProblem({ ...filled(), pickupAddress: '' })).toMatch(/հասցեն/)
    expect(preOrderFormProblem({ ...filled(), pickupCoords: '40.17, 44.51', pickupPrecision: '' })).toMatch(/հաստատվա/)
    expect(preOrderFormProblem({ ...filled(), weightKg: '50' })).toMatch(/Քաշը/)
  })

  it('where it goes is required — the description, coordinates alone are not enough', () => {
    expect(preOrderFormProblem({ ...filled(), destinationAddress: '' })).toMatch(/ուր պետք է տանել/)
    expect(preOrderFormProblem({ ...filled(), destinationAddress: ' ', destinationCoords: '40.2, 44.6' })).toMatch(/ուր պետք է տանել/)
    expect(build({ ...filled(), destinationAddress: '' }).ok).toBe(false)
    expect(build({ ...filled(), pickupCoords: 'abc', pickupPrecision: 'EXACT' }).ok).toBe(false)
  })
})

describe('wheels that do not roll = wheel skates (2026-11-17)', () => {
  it('«Ոչ» asks for skates (strict) and keeps the optional count; anything else sends neither', () => {
    const no = build({ ...filled(), wheelsRoll: false, wheelSkatesCount: '' })
    expect(no.ok && no.body.requirements).toMatchObject({ wheelsRoll: false, needsWheelSkates: true, wheelSkatesCount: null })
    for (const wheelsRoll of [true, null] as const) {
      const built = build({ ...filled(), wheelsRoll, wheelSkatesCount: '4' })
      expect(built.ok && built.body.requirements).toMatchObject({ wheelsRoll, needsWheelSkates: null, wheelSkatesCount: null })
    }
  })

  it('a locked gearbox asks for skates too, with the optional count', () => {
    const built = build({ ...filled(), wheelsRoll: true, gearboxLocked: true, wheelSkatesCount: '2' })
    expect(built.ok && built.body.requirements).toMatchObject({ gearboxLocked: true, needsWheelSkates: true, wheelSkatesCount: 2 })
    const free = build({ ...filled(), wheelsRoll: true, gearboxLocked: false, wheelSkatesCount: '2' })
    expect(free.ok && free.body.requirements).toMatchObject({ needsWheelSkates: null, wheelSkatesCount: null })
  })
})

describe('pre-order display helpers', () => {
  const base = {
    vehicle: { make: 'Toyota', model: 'Camry', weightKg: 1600 },
    requirements: { wheelsRoll: false, steeringLocked: null, gearboxLocked: true, needsManipulator: null, needsWheelSkates: true, wheelSkatesCount: 2 },
  }
  it('vehicle and chips', () => {
    expect(preOrderVehicle(base)).toBe('Toyota Camry · 1600 կգ')
    expect(preOrderVehicle({ vehicle: { make: null, model: null, weightKg: null } })).toBe('')
    expect(preOrderRequirementChips(base)).toEqual(['Անիվները չեն պտտվում · ռոլիկներ ×2', 'Տուփը փակ'])
  })
  it('state', () => {
    expect(preOrderStateLabel({ status: 'OPEN' }).tone).toBe('success')
    expect(preOrderStateLabel({ status: 'CLOSED' }).text).toBe('Փակված')
  })
})
