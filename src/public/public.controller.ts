import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator';
import { PublicService } from './public.service';

/** Live figures for the marketing site and sign-in screens. No personal data. */
@ApiTags('Public')
@Public()
@Controller('public')
export class PublicController {
  constructor(private readonly service: PublicService) {}

  @Get('stats')
  @ApiOperation({ summary: 'Platform totals for the landing page' })
  stats() {
    return this.service.stats();
  }

  @Get('featured-workers')
  @ApiOperation({ summary: 'Top-rated available workers (public profile fields only)' })
  featured(@Query('limit') limit?: string) {
    return this.service.featuredWorkers(Number(limit) || 3);
  }

  @Get('reviews')
  @ApiOperation({ summary: 'Recent highly rated reviews with comments (first name and initial only)' })
  reviews(@Query('limit') limit?: string) {
    return this.service.latestReviews(Number(limit) || 3);
  }

  @Get('pricing')
  @ApiOperation({ summary: 'Current plan prices and fees' })
  pricing() {
    return this.service.pricing();
  }
}
