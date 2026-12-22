import {
  Delete,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccountType, ExternalSource } from '../entities';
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
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.externalJobs.listExternalJobs({ source, stateId, lgaId, page, limit });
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
  @ApiOperation({ summary: 'Admin: edit a feed or switch it on and off' })
  update(@Param('id') id: string, @Body() body: { isActive?: boolean; name?: string; baseUrl?: string; apiKey?: string }) {
    const patch: Record<string, unknown> = {};
    for (const k of ['isActive', 'name', 'baseUrl', 'apiKey'] as const) if (body[k] !== undefined) patch[k] = body[k];
    return this.externalJobs.updateFeed(id, patch);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post('feeds/:id/sync')
  @ApiOperation({ summary: 'Admin: fetch a feed now and import new listings' })
  syncOne(@Param('id') id: string, @CurrentUser('id') adminId: string) {
    return this.externalJobs.syncFeed(id, adminId);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Delete('feeds/:id')
  @ApiOperation({ summary: 'Admin: remove a feed (its imported jobs stay)' })
  remove(@Param('id') id: string) {
    return this.externalJobs.deleteFeed(id);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post('sync')
  @ApiOperation({ summary: 'Admin: sync every active feed for a source now' })
  async sync(@Body() dto: SyncFeedDto, @CurrentUser('id') adminId: string) {
    const feeds = (await this.externalJobs.feeds()).filter((f) => f.source === dto.source && f.isActive);
    const results: unknown[] = [];
    for (const f of feeds) results.push(await this.externalJobs.syncFeed(f.id, adminId).catch((e) => ({ feedId: f.id, error: e.message })));
    return { synced: feeds.length, results };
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
