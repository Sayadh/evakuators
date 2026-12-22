import { describe, expect, it } from 'vitest'
import {
  EMPTY_ADMIN_DRIVER_FILTERS,
  toAdminDriversQuery,
  type AdminDriverFilterState,
} from '~/utils/adminDriverFilters'
import { getRegionCitySlugs, getRegionServiceZones } from '~/utils/geography'

const query = (state: Partial<AdminDriverFilterState>) =>
  // `vehicleTypes: []` so each case sees only its own filter, not the default types
  toAdminDriversQuery({ ...EMPTY_ADMIN_DRIVER_FILTERS, vehicleTypes: [], ...state })

describe('toAdminDriversQuery', () => {
  it('sends nothing for no filters', () => {
    expect(query({})).toEqual({})
  })

  it('sends a marz with its cities and corridors, like the public listing', () => {
    const result = query({ region: 'aragatsotn' })
    expect(result.region).toBe('aragatsotn')
    expect(result.regionCities!.split(',')).toEqual(getRegionCitySlugs('aragatsotn'))
  })

  it('sends a city as a city', () => {
    expect(query({ region: 'aragatsotn', place: 'ashtarak' })).toEqual({ city: 'ashtarak' })
  })

  it('sends a road corridor as a zone', () => {
    const zone = getRegionServiceZones('kotayk')[0]
    expect(zone).toBeDefined()
    expect(query({ region: 'kotayk', place: zone!.slug })).toEqual({ zone: zone!.slug })
  })

  it('sends all of Yerevan, or one district', () => {
    expect(query({ region: 'yerevan' })).toEqual({ yerevan: 'true' })
    expect(query({ region: 'yerevan', place: 'arabkir' })).toEqual({ district: 'arabkir' })
  })

  it('sends the operator filters only when set', () => {
    expect(
      query({
        search: '  Արամ ',
        vehicleTypes: ['flatbed', 'manipulator'],
        contact: 'hidden',
        works24: true,
        partner: true,
        wheelSkates: true,
      }),
    ).toEqual({
      search: 'Արամ',
      vehicleTypes: 'flatbed,manipulator',
      contact: 'hidden',
      works24: 'true',
      partner: 'true',
      wheelSkates: 'true',
    })
  })
})

describe('capacity band (2026-12-19)', () => {
  it('travels as its bounds, since the backend has no list of bands', () => {
    expect(query({ capacity: '3.5-5' })).toEqual({ minTons: '3.5', maxTons: '5' })
    expect(query({ capacity: 'up-to-2' })).toEqual({ maxTons: '2' })
    expect(query({ capacity: 'over-10' })).toEqual({ minTons: '10' })
  })

  it('sends nothing for «any» or an unknown band', () => {
    expect(query({ capacity: '' })).toEqual({})
    expect(query({ capacity: 'nope' })).toEqual({})
  })
})

describe('vehicle types (2026-12-19)', () => {
  it('opens on the two ordinary tow trucks', () => {
    expect(toAdminDriversQuery(EMPTY_ADMIN_DRIVER_FILTERS)).toEqual({ vehicleTypes: 'flatbed,sliding-platform' })
  })

  it('none ticked is every type, so nothing is sent', () => {
    expect(query({ vehicleTypes: [] })).toEqual({})
  })
})
