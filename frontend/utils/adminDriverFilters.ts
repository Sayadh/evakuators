import { LocationType } from '~/types/enums'
import type { ReferralPlace } from '~/types/referral'
import {
  cityOrDistrictLabel,
  getRegionCitySlugs,
  getRegionServiceZoneSlugs,
  regionLabel,
  resolveAreaType,
  YEREVAN_REGION_SLUG,
} from '~/utils/geography'

export interface AdminDriverFilterState {
  search: string
  /** A marz slug or `yerevan`; '' for everywhere */
  region: string
  /** A city, Yerevan district or road corridor inside `region`; '' for the whole region */
  place: string
  vehicleType: string
  contact: '' | 'visible' | 'hidden'
  works24: boolean
  partner: boolean
  wheelSkates: boolean
}

export const EMPTY_ADMIN_DRIVER_FILTERS: AdminDriverFilterState = {
  search: '',
  region: '',
  place: '',
  vehicleType: '',
  contact: '',
  works24: false,
  partner: false,
  wheelSkates: false,
}

/** The `GET /admin/drivers` query. A marz is sent with its cities and corridors, as the public listing does — the backend has no geography. */
export function toAdminDriversQuery(state: AdminDriverFilterState): Record<string, string> {
  const query: Record<string, string> = {}
  const search = state.search.trim()
  if (search) query.search = search

  if (state.region === YEREVAN_REGION_SLUG) {
    if (state.place) query.district = state.place
    else query.yerevan = 'true'
  } else if (state.region && state.place) {
    if (resolveAreaType(state.place) === LocationType.Route) query.zone = state.place
    else query.city = state.place
  } else if (state.region) {
    query.region = state.region
    const cities = getRegionCitySlugs(state.region)
    const zones = getRegionServiceZoneSlugs(state.region)
    if (cities.length) query.regionCities = cities.join(',')
    if (zones.length) query.regionZones = zones.join(',')
  }

  if (state.vehicleType) query.vehicleType = state.vehicleType
  if (state.contact) query.contact = state.contact
  if (state.works24) query.works24 = 'true'
  if (state.partner) query.partner = 'true'
  if (state.wheelSkates) query.wheelSkates = 'true'
  return query
}

/** The place a referral is filed against, from a region and an optional place inside it; null until a region is chosen */
export function referralPlace(region: string, place: string): ReferralPlace | null {
  if (!region) return null
  if (!place) return { slug: region, name: regionLabel(region), type: 'region' }
  const kind = resolveAreaType(place)
  const type = kind === LocationType.District ? 'district' : kind === LocationType.Route ? 'route' : 'city'
  return { slug: place, name: cityOrDistrictLabel(place), type }
}
