import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { MatchingService } from './matching.service';

@ApiTags('Matching')
@ApiBearerAuth('access-token')
@Controller('matching')
export class MatchingController {
  constructor(private readonly matching: MatchingService) {}

  @Get('recommendations')
  @ApiOperation({ summary: 'AI-style job recommendations for the current worker' })
  recommendations(
    @CurrentUser('id') userId: string,
    @Query('limit') limit = 10,
  ) {
    return this.matching.recommendations(userId, Number(limit));
  }

  @Get('jobs/:jobId/candidates')
  @ApiOperation({ summary: 'Best worker candidates for one of my jobs' })
  candidates(
    @CurrentUser() user: AuthUser,
    @Param('jobId') jobId: string,
    @Query('limit') limit = 10,
  ) {
    return this.matching.candidates(
      user.id,
      user.accountType,
      jobId,
      Number(limit),
    );
  }

  @Get('activity')
  @ApiOperation({ summary: 'Matching activity summary' })
  activity(@CurrentUser('id') userId: string) {
    return this.matching.activity(userId);
  }
}
