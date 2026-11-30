import { Controller, DefaultValuePipe, Get, ParseIntPipe, Query } from '@nestjs/common'
import { LatestReviewApi, ReviewsService } from './reviews.service'

/**
 * Site-wide review reads. Separate from ReviewsController, which is nested
 * under one tow truck (`/tow-trucks/:towTruckId/reviews`).
 */
@Controller('reviews')
export class LatestReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  /** Homepage strip: newest approved 4–5★ reviews of active drivers. `limit` is capped at 6 */
  @Get('latest')
  latest(@Query('limit', new DefaultValuePipe(3), ParseIntPipe) limit: number): Promise<LatestReviewApi[]> {
    return this.reviewsService.listLatest(limit)
  }
}
