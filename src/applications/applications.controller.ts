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
import { AccountType, ApplicationStatus } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { ApplicationsService } from './applications.service';
import {
  CreateApplicationDto,
  UpdateApplicationStatusDto,
} from './dto/applications.dto';

@ApiTags('Applications')
@ApiBearerAuth('access-token')
@Controller('applications')
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  @Roles(AccountType.WORKER, AccountType.BOTH, AccountType.CLIENT)
  @Post()
  @ApiOperation({ summary: 'Apply to a job' })
  apply(@CurrentUser('id') userId: string, @Body() dto: CreateApplicationDto) {
    return this.applications.apply(userId, dto);
  }

  @Get('mine')
  @ApiOperation({ summary: 'List my applications as a worker' })
  mine(
    @CurrentUser('id') userId: string,
    @Query('status') status?: ApplicationStatus,
  ) {
    return this.applications.mine(userId, status);
  }

  @Get('job/:jobId')
  @ApiOperation({ summary: 'List applications for one of my jobs' })
  forJob(@CurrentUser() user: AuthUser, @Param('jobId') jobId: string) {
    return this.applications.forJob(user.id, jobId, user.accountType);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one application' })
  findOne(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.applications.findOne(userId, id);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Accept, shortlist or reject an application' })
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateApplicationStatusDto,
  ) {
    return this.applications.updateStatus(
      user.id,
      user.accountType,
      id,
      dto.status,
    );
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Withdraw my application' })
  withdraw(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.applications.withdraw(userId, id);
  }
}
