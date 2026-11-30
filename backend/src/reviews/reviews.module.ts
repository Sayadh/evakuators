import { Module } from '@nestjs/common'
import { LatestReviewsController } from './latest-reviews.controller'
import { ReviewsController } from './reviews.controller'
import { ReviewsRepository } from './reviews.repository'
import { ReviewsService } from './reviews.service'

@Module({
  controllers: [ReviewsController, LatestReviewsController],
  providers: [ReviewsService, ReviewsRepository],
  exports: [ReviewsRepository],
})
export class ReviewsModule {}
