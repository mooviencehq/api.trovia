import { Body, Controller, Get, Headers, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AccountType } from '../entities';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { PaymentsService } from './payments.service';
import {
  EscrowDepositDto,
  FeatureJobDto,
  FundJobSplitDto,
  InitializePaymentDto,
  RefundEscrowDto,
  ReleaseEscrowDto,
  ResolveBankAccountDto,
  SubscribeDto,
  TransactionsQueryDto,
  UpdateBankAccountDto,
  WithdrawDto,
} from './dto/payments.dto';

@ApiTags('Payments')
@ApiBearerAuth('access-token')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('wallet')
  @ApiOperation({ summary: 'My wallet' })
  wallet(@CurrentUser('id') userId: string) {
    return this.payments.wallet(userId);
  }

  @Get('transactions')
  @ApiOperation({ summary: 'My transactions' })
  transactions(@CurrentUser('id') userId: string, @Query() query: TransactionsQueryDto) {
    return this.payments.transactions(userId, query);
  }

  @Get('earnings')
  @ApiOperation({ summary: 'Worker earnings summary' })
  earnings(@CurrentUser('id') userId: string) {
    return this.payments.earnings(userId);
  }

  @Get('spending')
  @ApiOperation({ summary: 'Client spending summary' })
  spending(@CurrentUser('id') userId: string) {
    return this.payments.spending(userId);
  }

  @Post('initialize')
  @ApiOperation({ summary: 'Top up my wallet through the payment provider checkout' })
  initialize(@CurrentUser('id') userId: string, @Body() dto: InitializePaymentDto) {
    return this.payments.fundWallet(userId, dto.amount, dto.callbackUrl);
  }

  @Post('initialize/bank-transfer')
  @ApiOperation({ summary: 'Top up my wallet by bank transfer (returns a one-off account number)' })
  initializeBankTransfer(@CurrentUser('id') userId: string, @Body() dto: InitializePaymentDto) {
    return this.payments.fundWalletBankTransfer(userId, dto.amount, dto.callbackUrl);
  }

  @Get('verify/:reference')
  @ApiOperation({ summary: 'Confirm any card payment after returning from Paystack' })
  verify(@CurrentUser('id') userId: string, @Param('reference') reference: string) {
    return this.payments.verify(userId, reference);
  }

  @Post('invoices/:invoiceId/pay')
  @ApiOperation({ summary: 'Pay an apprentice invoice' })
  payInvoice(
    @CurrentUser('id') userId: string,
    @Param('invoiceId') invoiceId: string,
    @Body('source') source?: string,
    @Body('callbackUrl') callbackUrl?: string,
  ) {
    return this.payments.payInvoice(userId, invoiceId, (source as any) || 'card', callbackUrl);
  }

  @Public()
  @Post('webhook')
  @ApiOperation({ summary: 'Paystack webhook receiver' })
  webhook(@Req() req: RawBodyRequest<Request>, @Headers('x-paystack-signature') signature?: string) {
    return this.payments.handleWebhook(req.rawBody, signature, req.body);
  }

  @Public()
  @Post('webhook/cloove')
  @ApiOperation({ summary: 'Cloove webhook receiver' })
  clooveWebhook(@Req() req: RawBodyRequest<Request>, @Headers('cloove-signature') signature?: string) {
    return this.payments.handleClooveWebhook(req.rawBody, signature, req.body);
  }

  @Get('escrow/:jobId')
  @ApiOperation({ summary: 'Money held in escrow for a job' })
  escrow(@CurrentUser() user: AuthUser, @Param('jobId') jobId: string) {
    return this.payments.escrowSummary(user.id, user.accountType, jobId);
  }

  @Roles(AccountType.CLIENT, AccountType.BOTH)
  @Post('escrow/deposit')
  @ApiOperation({ summary: 'Fund a job escrow from wallet or card' })
  deposit(@CurrentUser('id') userId: string, @Body() dto: EscrowDepositDto) {
    return this.payments.escrowDeposit(userId, dto.jobId, dto.amount, dto.source, dto.callbackUrl);
  }

  @Roles(AccountType.CLIENT, AccountType.BOTH)
  @Post('escrow/release')
  @ApiOperation({ summary: 'Pay a hired worker from escrow' })
  release(@CurrentUser('id') userId: string, @Body() dto: ReleaseEscrowDto) {
    return this.payments.releaseEscrow(userId, dto.jobId, dto.workerId, dto.amount);
  }

  @Roles(AccountType.CLIENT, AccountType.BOTH)
  @Post('escrow/fund-job')
  @ApiOperation({ summary: 'Pay for a job with an agreed materials + workmanship split' })
  fundJobSplit(@CurrentUser('id') userId: string, @Body() dto: FundJobSplitDto) {
    return this.payments.fundJobSplit(userId, dto.jobId, dto.source, dto.callbackUrl);
  }

  @Roles(AccountType.CLIENT, AccountType.BOTH)
  @Post('escrow/refund')
  @ApiOperation({ summary: 'Return unreleased escrow to my wallet' })
  refund(@CurrentUser('id') userId: string, @Body() dto: RefundEscrowDto) {
    return this.payments.refundEscrow(userId, dto.jobId);
  }

  @Get('banks')
  @ApiOperation({ summary: 'Banks available for withdrawals' })
  banks() {
    return this.payments.banks();
  }

  @Post('bank-account/resolve')
  @ApiOperation({ summary: 'Look up the account name before saving a bank account' })
  resolveBankAccount(@Body() dto: ResolveBankAccountDto) {
    return this.payments.resolveBankAccount(dto.accountNumber, dto.bankCode);
  }

  @Patch('bank-account')
  @ApiOperation({ summary: 'Save the bank account used for withdrawals' })
  bankAccount(@CurrentUser('id') userId: string, @Body() dto: UpdateBankAccountDto) {
    return this.payments.updateBankAccount(userId, dto);
  }

  @Post('withdraw')
  @ApiOperation({ summary: 'Withdraw to my bank account' })
  withdraw(@CurrentUser('id') userId: string, @Body() dto: WithdrawDto) {
    return this.payments.withdraw(userId, dto.amount);
  }

  @Get('receiving-account')
  @ApiOperation({ summary: 'Bank account to transfer money to for a manual wallet top-up' })
  receivingAccount() {
    return this.payments.receivingAccount();
  }

  @Post('deposit/manual')
  @ApiOperation({ summary: 'Claim a manual bank-transfer top-up (creates a pending deposit)' })
  claimManualDeposit(@CurrentUser('id') userId: string, @Body() dto: InitializePaymentDto) {
    return this.payments.claimManualDeposit(userId, dto.amount);
  }

  @Get('plans')
  @ApiOperation({ summary: 'Plan prices and my current plan' })
  plans(@CurrentUser('id') userId: string) {
    return this.payments.plans(userId);
  }

  @Get('subscriptions')
  @ApiOperation({ summary: 'My subscription history' })
  subscriptions(@CurrentUser('id') userId: string) {
    return this.payments.subscriptions(userId);
  }

  @Post('subscriptions')
  @ApiOperation({ summary: 'Start a Professional or Business plan' })
  subscribe(@CurrentUser('id') userId: string, @Body() dto: SubscribeDto) {
    return this.payments.subscribe(userId, dto.plan, dto.source, dto.callbackUrl);
  }

  @Get('subscriptions/verify/:reference')
  @ApiOperation({ summary: 'Confirm a plan payment' })
  verifySubscription(@CurrentUser('id') userId: string, @Param('reference') reference: string) {
    return this.payments.verify(userId, reference);
  }

  @Roles(AccountType.CLIENT, AccountType.BOTH)
  @Post('jobs/:jobId/feature')
  @ApiOperation({ summary: 'Promote a job' })
  featureJob(@CurrentUser('id') userId: string, @Param('jobId') jobId: string, @Body() dto: FeatureJobDto) {
    return this.payments.featureJob(userId, jobId, dto.visibility, dto.durationDays, dto.source, dto.callbackUrl);
  }

  @Get('jobs/feature/verify/:reference')
  @ApiOperation({ summary: 'Confirm a promotion payment' })
  verifyFeature(@CurrentUser('id') userId: string, @Param('reference') reference: string) {
    return this.payments.verify(userId, reference);
  }
}
