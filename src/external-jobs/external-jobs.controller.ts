import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccountType, ExternalSource } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CreateFeedDto, SyncFeedDto } from './dto/external-jobs.dto';
import { ExternalJobsService } from './external-jobs.service';

@ApiTags('External Jobs')
@Controller('external-jobs')
export class ExternalJobsController {
  constructor(private readonly externalJobs: ExternalJobsService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Browse aggregated external jobs' })
  list(
    @Query('source') source?: ExternalSource,
    @Query('stateId') stateId?: string,
    @Query('lgaId') lgaId?: string,
  ) {
    return this.externalJobs.list(source, stateId, lgaId);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Get('feeds')
  @ApiOperation({ summary: 'Admin: list external feeds' })
  feeds() {
    return this.externalJobs.feeds();
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post('feeds')
  @ApiOperation({ summary: 'Admin: add an external feed' })
  createFeed(@Body() dto: CreateFeedDto) {
    return this.externalJobs.createFeed(dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Patch('feeds/:id')
  @ApiOperation({ summary: 'Admin: enable or disable a feed' })
  toggle(@Param('id') id: string, @Body('isActive') isActive: boolean) {
    return this.externalJobs.toggleFeed(id, isActive);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post('sync')
  @ApiOperation({ summary: 'Admin: mark a source feed as synced' })
  sync(@Body() dto: SyncFeedDto) {
    return this.externalJobs.markSynced(dto.source);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post('import')
  @ApiOperation({ summary: 'Admin: import normalized external jobs' })
  import(
    @CurrentUser('id') adminId: string,
    @Body()
    body: {
      source: ExternalSource;
      jobs: Array<{
        title: string;
        description: string;
        categoryId: string;
        stateId: string;
        lgaId: string;
        externalUrl: string;
        externalId?: string;
        minBudget?: number;
        maxBudget?: number;
      }>;
    },
  ) {
    return this.externalJobs.importJobs(adminId, body.source, body.jobs);
  }
}
