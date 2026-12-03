import type { AdminNearestItem } from '~/types/adminNearest'
import { formatDistance, formatDuration } from '~/utils/formatDistance'

/** «Ճանապարհով՝ 3.2 կմ · 8 րոպե», or the straight line when there is no road figure */
export function nearestDistanceLine(item: AdminNearestItem): string {
  if (item.roadMeters !== undefined && item.durationSeconds !== undefined) {
    return `Ճանապարհով՝ ${formatDistance(item.roadMeters)} · ${formatDuration(item.durationSeconds)}`
  }
  return `Ուղիղ գծով՝ ${formatDistance(item.straightLineMeters)}`
}

/** Where the distance is measured from, so a parking spot is never read as a live position */
export function nearestPositionLine(item: AdminNearestItem): string {
  if (item.position === 'BASE') return 'Կայանատեղից'
  const seconds = item.gpsAgeSeconds ?? 0
  return seconds < 60 ? 'Հավելվածից՝ հենց հիմա' : `Հավելվածից՝ ${Math.round(seconds / 60)} րոպե առաջ`
}
