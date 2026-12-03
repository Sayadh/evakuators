import { describe, expect, it } from 'vitest'
import {
  EMPTY_ADMIN_DRIVER_FILTERS,
  toAdminDriversQuery,
  type AdminDriverFilterState,
} from '~/utils/adminDriverFilters'
import { getRegionCitySlugs, getRegionServiceZones } from '~/utils/geography'

const query = (state: Partial<AdminDriverFilterState>) =>
  toAdminDriversQuery({ ...EMPTY_ADMIN_DRIVER_FILTERS, ...state })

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
        vehicleType: 'flatbed',
        contact: 'hidden',
        works24: true,
        partner: true,
        wheelSkates: true,
      }),
    ).toEqual({
      search: 'Արամ',
      vehicleType: 'flatbed',
      contact: 'hidden',
      works24: 'true',
      partner: 'true',
      wheelSkates: 'true',
    })
  })
})
