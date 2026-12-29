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
import { AccountType, ApprenticeshipStatus } from '../entities';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { ApprenticeshipsService } from './apprenticeships.service';
import {
  CreateApprenticePaymentPlanDto,
  CreateApprenticeshipRequestDto,
  UpdateApprenticeSettingsDto,
  UpdateApprenticeshipRequestStatusDto,
} from './dto/apprenticeships.dto';

@ApiTags('Apprenticeships')
@ApiBearerAuth('access-token')
@Controller('apprenticeships')
export class ApprenticeshipsController {
  constructor(private readonly svc: ApprenticeshipsService) {}

  // Artisan settings
  @Roles(AccountType.WORKER, AccountType.BOTH, AccountType.ADMIN)
  @Get('me/settings')
  settings(@CurrentUser('id') userId: string) {
    return this.svc.getSettings(userId);
  }

  @Roles(AccountType.WORKER, AccountType.BOTH, AccountType.ADMIN)
  @Patch('me/settings')
  updateSettings(@CurrentUser('id') userId: string, @Body() dto: UpdateApprenticeSettingsDto) {
    return this.svc.updateSettings(userId, dto);
  }

  // Payment plans
  @Roles(AccountType.WORKER, AccountType.BOTH, AccountType.ADMIN)
  @Get('me/payment-plans')
  myPlans(@CurrentUser('id') userId: string) {
    return this.svc.listPaymentPlans(userId);
  }

  @Roles(AccountType.WORKER, AccountType.BOTH, AccountType.ADMIN)
  @Post('me/payment-plans')
  createPlan(@CurrentUser('id') userId: string, @Body() dto: CreateApprenticePaymentPlanDto) {
    return this.svc.createPaymentPlan(userId, dto);
  }

  @Roles(AccountType.WORKER, AccountType.BOTH, AccountType.ADMIN)
  @Delete('me/payment-plans/:id')
  deletePlan(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.svc.deletePaymentPlan(userId, id);
  }

  // Apprentice requests
  @Roles(AccountType.APPRENTICE, AccountType.CLIENT, AccountType.WORKER, AccountType.BOTH, AccountType.ADMIN)
  @Post('requests')
  createRequest(@CurrentUser('id') userId: string, @Body() dto: CreateApprenticeshipRequestDto) {
    return this.svc.createRequest(userId, dto);
  }

  @Roles(AccountType.APPRENTICE, AccountType.CLIENT, AccountType.WORKER, AccountType.BOTH, AccountType.ADMIN)
  @Get('requests/mine')
  myRequests(@CurrentUser('id') userId: string) {
    return this.svc.listMyRequests(userId);
  }

  @Roles(AccountType.WORKER, AccountType.BOTH, AccountType.ADMIN)
  @Get('requests/received')
  receivedRequests(
    @CurrentUser('id') userId: string,
    @Query('status') status?: string,
  ) {
    return this.svc.listReceivedRequests(userId, status);
  }

  @Get('requests/:id')
  getRequest(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.svc.getRequest(userId, id);
  }

  @Roles(AccountType.WORKER, AccountType.BOTH, AccountType.ADMIN)
  @Patch('requests/:id/status')
  decideRequest(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateApprenticeshipRequestStatusDto,
  ) {
    return this.svc.updateRequestStatus(userId, id, dto);
  }

  @Roles(AccountType.APPRENTICE, AccountType.CLIENT, AccountType.WORKER, AccountType.BOTH, AccountType.ADMIN)
  @Patch('requests/:id/withdraw')
  withdrawRequest(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.svc.withdrawRequest(userId, id);
  }

  // Contracts
  @Get('mine')
  myApprenticeships(@CurrentUser('id') userId: string) {
    return this.svc.listMyApprenticeships(userId);
  }

  @Get(':id')
  getApprenticeship(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.svc.getApprenticeship(userId, id);
  }

  @Roles(AccountType.WORKER, AccountType.BOTH, AccountType.ADMIN)
  @Patch(':id/status')
  updateStatus(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body('status') status: ApprenticeshipStatus,
  ) {
    return this.svc.updateApprenticeshipStatus(userId, id, status);
  }

  // Admin
  @Roles(AccountType.ADMIN)
  @Get('admin/all')
  adminAll(@Query('status') status?: string) {
    return this.svc.listAllApprenticeships(status);
  }

  @Roles(AccountType.ADMIN)
  @Get('admin/requests')
  adminRequests(@Query('status') status?: string) {
    return this.svc.listAllRequests(status);
  }

  @Roles(AccountType.ADMIN)
  @Get('admin/stats')
  adminStats() {
    return this.svc.adminStats();
  }

  // Progress
  @Get(':id/progress')
  progress(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.svc.listProgress(id, userId);
  }

  @Post(':id/progress')
  addProgress(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body('note') note: string,
    @Body('milestone') milestone?: string,
  ) {
    return this.svc.addProgress(id, userId, note, milestone);
  }
}
