import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccountType, JobStatus } from '../entities';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import {
  AddJobProgressDto,
  AgreeJobPriceDto,
  CreateJobDto,
  JobQueryDto,
  UpdateJobDto,
  UpdateJobStatusDto,
} from './dto/jobs.dto';
import { JobsService } from './jobs.service';

@ApiTags('Jobs')
@Controller('jobs')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Search and filter open jobs' })
  list(@Query() query: JobQueryDto) {
    return this.jobs.list(query);
  }

  @Public()
  @Get('featured')
  @ApiOperation({ summary: 'Featured, urgent and sponsored jobs' })
  featured() {
    return this.jobs.featured();
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.CLIENT, AccountType.BOTH, AccountType.ADMIN)
  @Get('mine')
  @ApiOperation({ summary: 'Jobs posted by the current client' })
  mine(@CurrentUser('id') userId: string, @Query() query: JobQueryDto) {
    return this.jobs.myJobs(userId, query);
  }

  @Roles(AccountType.WORKER, AccountType.BOTH)
  @Get('hired')
  hired(@CurrentUser('id') userId: string, @Query('status') status?: JobStatus) {
    return this.jobs.hiredJobs(userId, status);
  }

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'Get a job by id, reference or slug' })
  findOne(@Param('id') id: string, @Query('userId') userId?: string) {
    return this.jobs.findOne(id, userId);
  }

  @Get(':id/progress')
  @ApiOperation({ summary: 'Photos, videos and notes posted by the hired pro' })
  progress(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.jobs.progressFor(user.id, user.accountType, id);
  }

  @Roles(AccountType.WORKER, AccountType.BOTH)
  @Post(':id/progress')
  @ApiOperation({ summary: 'Post a progress update (note, photos, videos) as the hired pro' })
  addProgress(@CurrentUser('id') userId: string, @Param('id') id: string, @Body() dto: AddJobProgressDto) {
    return this.jobs.addProgress(userId, id, dto);
  }

  @Roles(AccountType.CLIENT, AccountType.BOTH, AccountType.ADMIN)
  @Post(':id/agreement')
  @ApiOperation({ summary: 'Agree the price split: materials + workmanship (+ optional agent monitoring)' })
  agreePrice(@CurrentUser('id') userId: string, @Param('id') id: string, @Body() dto: AgreeJobPriceDto) {
    return this.jobs.agreePrice(userId, id, dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.CLIENT, AccountType.BOTH, AccountType.ADMIN)
  @Post()
  @ApiOperation({ summary: 'Create a job (draft or published)' })
  create(@CurrentUser('id') userId: string, @Body() dto: CreateJobDto) {
    return this.jobs.create(userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.CLIENT, AccountType.BOTH, AccountType.ADMIN)
  @Patch(':id')
  @ApiOperation({ summary: 'Update a job' })
  update(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateJobDto,
  ) {
    return this.jobs.update(userId, id, dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.CLIENT, AccountType.BOTH, AccountType.ADMIN)
  @Post(':id/publish')
  @ApiOperation({ summary: 'Publish a draft job' })
  publish(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.jobs.publish(userId, id);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.CLIENT, AccountType.BOTH, AccountType.ADMIN)
  @Patch(':id/status')
  @ApiOperation({ summary: 'Move a job to another status' })
  updateStatus(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateJobStatusDto,
  ) {
    return this.jobs.updateStatus(userId, id, dto.status);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.CLIENT, AccountType.BOTH, AccountType.ADMIN)
  @Post(':id/complete')
  complete(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.jobs.complete(userId, id);
  }

  @Roles(AccountType.CLIENT, AccountType.BOTH, AccountType.ADMIN)
  @Delete(':id')
  @ApiOperation({ summary: 'Delete a job' })
  remove(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.jobs.remove(userId, id);
  }
}
