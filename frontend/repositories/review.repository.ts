import { apiFetch } from './apiClient'
import type { CreateReviewPayload, LatestReview, Review } from '~/types/review'

/** Public review reads/writes for a single tow truck (see backend ReviewsController) */
export const reviewRepository = {
  listForTruck(towTruckId: number): Promise<Review[]> {
    return apiFetch<Review[]>(`/tow-trucks/${towTruckId}/reviews`)
  },

  /** Newest approved 4–5★ reviews of active drivers, site-wide (backend caps `limit` at 6) */
  listLatest(limit: number): Promise<LatestReview[]> {
    return apiFetch<LatestReview[]>(`/reviews/latest?limit=${limit}`)
  },

  /** New reviews are created unapproved — they go through admin moderation before showing publicly */
  create(towTruckId: number, payload: CreateReviewPayload): Promise<Review> {
    return apiFetch<Review>(`/tow-trucks/${towTruckId}/reviews`, {
      method: 'POST',
      body: payload as unknown as Record<string, unknown>,
    })
  },
}
