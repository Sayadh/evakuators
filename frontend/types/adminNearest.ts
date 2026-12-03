import type { AdminDriver } from '~/types/adminDriver'

/** Mirrors backend `live-dispatch/nest/admin-nearest.ts` */
export interface AdminNearestItem {
  driver: AdminDriver
  /** APP — an available driver's live GPS; BASE — the parking in their profile */
  position: 'APP' | 'BASE'
  gpsAgeSeconds?: number
  straightLineMeters: number
  roadMeters?: number
  durationSeconds?: number
}

export interface AdminNearestResponse {
  items: AdminNearestItem[]
  routed: boolean
}
