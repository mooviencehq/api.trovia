import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { ReviewsService } from './reviews.service';
import { CreateReviewDto } from './dto/reviews.dto';

@ApiTags('Reviews')
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @ApiBearerAuth('access-token')
  @Post()
  @ApiOperation({ summary: 'Leave a review after a job' })
  create(@CurrentUser('id') userId: string, @Body() dto: CreateReviewDto) {
    return this.reviews.create(userId, dto);
  }

  @Public()
  @Get('user/:userId')
  @ApiOperation({ summary: 'Reviews received by a user' })
  forUser(@Param('userId') userId: string) {
    return this.reviews.forUser(userId);
  }

  @ApiBearerAuth('access-token')
  @Get('me/written')
  @ApiOperation({ summary: 'Reviews I have written' })
  written(@CurrentUser('id') userId: string) {
    return this.reviews.written(userId);
  }
}
