import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccountType } from '../entities';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { ReviewsService } from './reviews.service';
import { CreateReviewDto } from './dto/reviews.dto';

@ApiTags('Reviews')
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @ApiBearerAuth('access-token')
  @Post()
  @ApiOperation({ summary: 'Leave a review after a completed job' })
  create(@CurrentUser('id') userId: string, @Body() dto: CreateReviewDto) {
    return this.reviews.create(userId, dto);
  }

  @Public()
  @Get('user/:userId')
  @ApiOperation({ summary: 'Reviews received by a user' })
  forUser(@Param('userId') userId: string) {
    return this.reviews.forUser(userId);
  }

  @Public()
  @Get('job/:jobId')
  @ApiOperation({ summary: 'Reviews for a job' })
  forJob(@Param('jobId') jobId: string) {
    return this.reviews.forJob(jobId);
  }

  @ApiBearerAuth('access-token')
  @Get('me/written')
  @ApiOperation({ summary: 'Reviews I have written' })
  written(@CurrentUser('id') userId: string) {
    return this.reviews.written(userId);
  }

  @ApiBearerAuth('access-token')
  @Get('me/received')
  @ApiOperation({ summary: 'Reviews I have received' })
  received(@CurrentUser('id') userId: string) {
    return this.reviews.received(userId);
  }

  @ApiBearerAuth('access-token')
  @Delete(':id')
  @ApiOperation({ summary: 'Delete my review' })
  remove(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.reviews.remove(userId, id);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Get('admin/all')
  @ApiOperation({ summary: 'Admin: all reviews' })
  adminList(@Query('page') page?: string, @Query('limit') limit?: string, @Query('rating') rating?: string, @Query('search') search?: string) {
    return this.reviews.adminList({ page: Number(page), limit: Number(limit), rating: Number(rating) || undefined, search });
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Delete('admin/:id')
  @ApiOperation({ summary: 'Admin: remove a review' })
  adminRemove(@Param('id') id: string) {
    return this.reviews.adminRemove(id);
  }
}
