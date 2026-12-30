import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccountType } from '../entities';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { PaginationDto } from '../common/dto/pagination.dto';
import { AdminService } from './admin.service';
import { PaymentsAdminService } from '../payments/payments-admin.service';
import {
  AdminApplicationsQueryDto,
  AdminAuditQueryDto,
  AdminDisputesQueryDto,
  AdminJobsQueryDto,
  AdminLocationLogsQueryDto,
  AdminReportsQueryDto,
  AdminSubscriptionsQueryDto,
  AdminTransactionsQueryDto,
  AdminUpdateUserDto,
  AdminUsersQueryDto,
  AdminVerificationQueryDto,
  AnnouncementDto,
  CreateAdminDto,
  CreditWalletDto,
  PromoteJobDto,
  ResolveDisputeDto,
  UpdateJobStatusDto,
  UpdateReportDto,
  UpdateProviderConfigDto,
  UpdateSettingDto,
  UpdateTrustScoreDto,
  UpdateUserStatusDto,
} from './dto/admin.dto';

@ApiTags('Admin')
@ApiBearerAuth('access-token')
@Roles(AccountType.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly paymentsAdmin: PaymentsAdminService,
  ) {}

  @Get('nav-counts')
  @ApiOperation({ summary: 'Items waiting for an admin, for sidebar badges' })
  navCounts() {
    return this.admin.navCounts();
  }

  @Get('overview')
  @ApiOperation({ summary: 'Platform totals, 14-day activity and latest records' })
  overview() {
    return this.admin.overview();
  }

  // users
  @Get('users')
  users(@Query() q: AdminUsersQueryDto) {
    return this.admin.listUsers(q);
  }

  @Get('users/:id')
  user(@Param('id') id: string) {
    return this.admin.userDetail(id);
  }

  @Post('users/:id/wallet/credit')
  @ApiOperation({ summary: 'Manually credit a member’s wallet (manual top-up)' })
  creditWallet(@CurrentUser('id') actor: string, @Param('id') id: string, @Body() dto: CreditWalletDto) {
    return this.admin.creditWallet(actor, id, dto.amount, dto.note);
  }

  @Patch('users/:id/status')
  userStatus(@CurrentUser('id') actor: string, @Param('id') id: string, @Body() dto: UpdateUserStatusDto) {
    return this.admin.updateUserStatus(actor, id, dto.status, dto.reason);
  }

  @Patch('users/:id/trust-score')
  trustScore(@CurrentUser('id') actor: string, @Param('id') id: string, @Body() dto: UpdateTrustScoreDto) {
    return this.admin.updateTrustScore(actor, id, dto.trustScore);
  }

  @Patch('users/:id')
  updateUser(@CurrentUser('id') actor: string, @Param('id') id: string, @Body() dto: AdminUpdateUserDto) {
    return this.admin.updateUser(actor, id, dto);
  }

  @Delete('users/:id')
  deleteUser(@CurrentUser('id') actor: string, @Param('id') id: string) {
    return this.admin.deleteUser(actor, id);
  }

  @Get('admins')
  admins() {
    return this.admin.admins();
  }

  @Post('admins')
  createAdmin(@CurrentUser('id') actor: string, @Body() dto: CreateAdminDto) {
    return this.admin.createAdmin(actor, dto);
  }

  @Get('location-logs')
  locationLogs(@Query() q: AdminLocationLogsQueryDto) {
    return this.admin.locationLogs(q);
  }

  @Get('verification')
  verification(@Query() q: AdminVerificationQueryDto) {
    return this.admin.verificationQueue(q);
  }

  // jobs
  @Get('jobs')
  jobs(@Query() q: AdminJobsQueryDto) {
    return this.admin.listJobs(q);
  }

  @Patch('jobs/:id/status')
  jobStatus(@CurrentUser('id') actor: string, @Param('id') id: string, @Body() dto: UpdateJobStatusDto) {
    return this.admin.updateJobStatus(actor, id, dto.status, dto.reason);
  }

  @Patch('jobs/:id/promotion')
  promote(@CurrentUser('id') actor: string, @Param('id') id: string, @Body() dto: PromoteJobDto) {
    return this.admin.promoteJob(actor, id, dto.visibility, dto.days);
  }

  @Get('applications')
  applications(@Query() q: AdminApplicationsQueryDto) {
    return this.admin.listApplications(q);
  }

  // money
  @Get('transactions')
  transactions(@Query() q: AdminTransactionsQueryDto) {
    return this.admin.listTransactions(q);
  }

  @Post('transactions/:id/approve-deposit')
  @ApiOperation({ summary: 'Approve a pending manual deposit and credit the member’s wallet' })
  approveDeposit(@CurrentUser('id') actor: string, @Param('id') id: string) {
    return this.admin.approveManualDeposit(actor, id);
  }

  @Get('finance')
  @ApiOperation({ summary: 'Revenue, money flows and 12-month series' })
  finance() {
    return this.admin.finance();
  }

  @Get('subscriptions')
  subscriptions(@Query() q: AdminSubscriptionsQueryDto) {
    return this.admin.listSubscriptions(q);
  }

  @Get('subscriptions/free')
  freePlan(@Query() q: PaginationDto) {
    return this.admin.freePlanUsers(q);
  }

  // trust
  @Get('reports')
  reports(@Query() q: AdminReportsQueryDto) {
    return this.admin.listReports(q);
  }

  @Patch('reports/:id')
  report(@CurrentUser('id') actor: string, @Param('id') id: string, @Body() dto: UpdateReportDto) {
    return this.admin.updateReport(actor, id, dto.status, dto.note);
  }

  @Get('disputes')
  disputes(@Query() q: AdminDisputesQueryDto) {
    return this.admin.listDisputes(q);
  }

  @Patch('disputes/:id')
  dispute(@CurrentUser('id') actor: string, @Param('id') id: string, @Body() dto: ResolveDisputeDto) {
    return this.admin.resolveDispute(actor, id, dto.status, dto.resolution);
  }

  // other lists
  @Get('saved-searches')
  savedSearches(@Query() q: PaginationDto) {
    return this.admin.listSavedSearches(q);
  }

  @Delete('saved-searches/:id')
  deleteSavedSearch(@CurrentUser('id') actor: string, @Param('id') id: string) {
    return this.admin.deleteSavedSearch(actor, id);
  }

  @Get('threads')
  @ApiOperation({ summary: 'Conversation metadata (no message content)' })
  threads(@Query() q: PaginationDto) {
    return this.admin.listThreads(q);
  }

  @Delete('threads/:id')
  deleteThread(@CurrentUser('id') actor: string, @Param('id') id: string) {
    return this.admin.deleteThread(actor, id);
  }

  @Get('audit-logs')
  auditLogs(@Query() q: AdminAuditQueryDto) {
    return this.admin.listAuditLogs(q);
  }

  // settings & announcements
  @Get('settings')
  settings() {
    return this.admin.settingsAll();
  }

  @Patch('settings/:key')
  setSetting(@CurrentUser('id') actor: string, @Param('key') key: string, @Body() dto: UpdateSettingDto) {
    return this.admin.setSetting(actor, key, dto.value);
  }

  @Delete('settings/:key')
  resetSetting(@CurrentUser('id') actor: string, @Param('key') key: string) {
    return this.admin.resetSetting(actor, key);
  }

  // payment providers
  @Get('payments/providers')
  @ApiOperation({ summary: 'Payment provider configuration (secrets masked)' })
  providerConfig() {
    return this.paymentsAdmin.getConfig();
  }

  @Patch('payments/providers')
  @ApiOperation({ summary: 'Set the active payment provider and update provider credentials' })
  updateProviderConfig(@CurrentUser('id') actor: string, @Body() dto: UpdateProviderConfigDto) {
    return this.paymentsAdmin.updateConfig(actor, dto as any);
  }

  @Post('payments/providers/cloove/test')
  @ApiOperation({ summary: 'Check the Cloove API key and wallet balance' })
  testCloove() {
    return this.paymentsAdmin.testCloove();
  }

  @Get('payments/cloove/overview')
  @ApiOperation({ summary: 'Cloove wallet balance, payout accounts, transactions and withdrawals' })
  clooveOverview() {
    return this.paymentsAdmin.clooveOverview();
  }

  @Post('payments/cloove/sync')
  @ApiOperation({ summary: 'Recheck pending funding and withdrawals against Cloove' })
  syncCloove() {
    return this.paymentsAdmin.syncCloove();
  }

  @Get('announcements')
  announcements(@Query() q: PaginationDto) {
    return this.admin.announcements(q);
  }

  @Post('announcements')
  announce(@CurrentUser('id') actor: string, @Body() dto: AnnouncementDto) {
    return this.admin.announce(actor, dto);
  }

  @Post('users/profile-reminders')
  @ApiOperation({ summary: 'Email users with incomplete accounts to update them now' })
  profileReminders(@CurrentUser('id') actor: string) {
    return this.admin.sendProfileReminders(actor);
  }
}
