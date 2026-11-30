import { Injectable, NotFoundException } from '@nestjs/common'
import type { Review } from '@prisma/client'
import type { CreateReviewDto } from './dto/create-review.dto'
import { LATEST_REVIEWS_MAX_LIMIT, ReviewsRepository } from './reviews.repository'

export interface ReviewApi {
  id: number
  authorName: string
  rating: number
  text: string
  cityName?: string
  date: string
}

/** A homepage review: the review plus who it is about, so the card can link there */
export interface LatestReviewApi extends ReviewApi {
  towTruck: { slug: string; driverName: string }
}

@Injectable()
export class ReviewsService {
  constructor(private readonly repository: ReviewsRepository) {}

  async listForTowTruck(towTruckId: number): Promise<ReviewApi[]> {
    const reviews = await this.repository.findApprovedByTowTruckId(towTruckId)
    return reviews.map((review) => this.toApi(review))
  }

  async listLatest(limit: number): Promise<LatestReviewApi[]> {
    const capped = Math.min(Math.max(Math.trunc(limit) || 1, 1), LATEST_REVIEWS_MAX_LIMIT)
    const reviews = await this.repository.findLatestApproved(capped)
    return reviews.map((review) => ({
      ...this.toApi(review),
      towTruck: { slug: review.towTruck.slug, driverName: review.towTruck.driverName },
    }))
  }

  /** New reviews are created unapproved and become public after moderation */
  async create(towTruckId: number, dto: CreateReviewDto): Promise<ReviewApi> {
    const exists = await this.repository.towTruckExists(towTruckId)
    if (exists === 0) {
      throw new NotFoundException('Էվակուատորը չի գտնվել')
    }

    const review = await this.repository.create({
      towTruckId,
      authorName: dto.authorName,
      rating: dto.rating,
      text: dto.text,
      cityName: dto.cityName,
    })

    return this.toApi(review)
  }

  private toApi(review: Review): ReviewApi {
    return {
      id: review.id,
      authorName: review.authorName,
      rating: review.rating,
      text: review.text,
      cityName: review.cityName ?? undefined,
      date: review.createdAt.toISOString(),
    }
  }
}
