import { describe, expect, it } from 'vitest'
import type { AdminNearestItem } from '~/types/adminNearest'
import { nearestDistanceLine, nearestPositionLine } from '~/utils/adminNearest'

const item = (patch: Partial<AdminNearestItem>): AdminNearestItem =>
  ({ driver: {}, position: 'BASE', straightLineMeters: 4300, ...patch }) as AdminNearestItem

describe('nearestDistanceLine', () => {
  it('shows the road distance and time when routed', () => {
    expect(nearestDistanceLine(item({ roadMeters: 5200, durationSeconds: 540 }))).toBe('Ճանապարհով՝ 5.2 կմ · 9 րոպե')
  })

  it('says straight line when there is no road figure', () => {
    expect(nearestDistanceLine(item({}))).toBe('Ուղիղ գծով՝ 4.3 կմ')
  })
})

describe('nearestPositionLine', () => {
  it('tells a parking spot from a live position', () => {
    expect(nearestPositionLine(item({}))).toBe('Կայանատեղից')
    expect(nearestPositionLine(item({ position: 'APP', gpsAgeSeconds: 20 }))).toBe('Հավելվածից՝ հենց հիմա')
    expect(nearestPositionLine(item({ position: 'APP', gpsAgeSeconds: 100 }))).toBe('Հավելվածից՝ 2 րոպե առաջ')
  })
})
