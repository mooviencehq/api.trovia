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
import { JobStatus } from '../entities';
import { Roles } from '../common/decorators/roles.decorator';
import { AdminService } from './admin.service';
import {
  AdminJobsQueryDto,
  AdminUsersQueryDto,
  UpdateSettingDto,
  UpdateUserStatusDto,
} from './dto/admin.dto';

@ApiTags('Admin')
@ApiBearerAuth('access-token')
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Platform overview metrics' })
  overview() {
    return this.admin.overview();
  }

  @Get('users')
  @ApiOperation({ summary: 'List and search users' })
  users(@Query() query: AdminUsersQueryDto) {
    return this.admin.users(query);
  }

  @Patch('users/:id/status')
  @ApiOperation({ summary: 'Suspend or reactivate a user' })
  updateUser(@Param('id') id: string, @Body() dto: UpdateUserStatusDto) {
    return this.admin.updateUserStatus(id, { status: dto.status });
  }

  @Get('jobs')
  @ApiOperation({ summary: 'List all jobs' })
  jobs(@Query() query: AdminJobsQueryDto) {
    return this.admin.jobs(query);
  }

  @Patch('jobs/:id/status')
  @ApiOperation({ summary: 'Moderate a job status' })
  updateJob(@Param('id') id: string, @Body('status') status: JobStatus) {
    return this.admin.updateJob(id, { status });
  }

  @Get('transactions')
  @ApiOperation({ summary: 'List all transactions' })
  transactions(@Query() query: { page?: number; limit?: number; status?: any }) {
    return this.admin.transactions(query);
  }

  @Get('subscriptions')
  @ApiOperation({ summary: 'List all subscriptions' })
  subscriptions() {
    return this.admin.subscriptions();
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'List audit logs' })
  auditLogs(@Query() query: { page?: number; limit?: number; entity?: string; actorId?: string }) {
    return this.admin.auditLogs(query);
  }

  @Get('settings')
  @ApiOperation({ summary: 'List platform settings' })
  settings() {
    return this.admin.settings();
  }

  @Post('settings')
  @ApiOperation({ summary: 'Create or update a platform setting' })
  setSetting(@Body() dto: { key: string; value: any }) {
    return this.admin.updateSetting(dto.key, dto.value);
  }
}
