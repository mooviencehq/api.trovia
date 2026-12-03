import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JobVisibility } from '@prisma/client';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { PaymentsService } from './payments.service';
import {
  EscrowDepositDto,
  FeatureJobDto,
  InitializePaymentDto,
  ReleaseEscrowDto,
  SubscribeDto,
  WithdrawDto,
} from './dto/payments.dto';

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @ApiBearerAuth('access-token')
  @Get('wallet')
  @ApiOperation({ summary: 'Get my wallet' })
  wallet(@CurrentUser('id') userId: string) {
    return this.payments.wallet(userId);
  }

  @ApiBearerAuth('access-token')
  @Get('transactions')
  @ApiOperation({ summary: 'List my transactions' })
  transactions(@CurrentUser('id') userId: string) {
    return this.payments.transactions(userId);
  }

  @ApiBearerAuth('access-token')
  @Post('initialize')
  @ApiOperation({ summary: 'Initialize a Paystack payment' })
  initialize(
    @CurrentUser('id') userId: string,
    @Body() dto: InitializePaymentDto,
  ) {
    return this.payments.initialize(userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Get('verify/:reference')
  @ApiOperation({ summary: 'Verify a Paystack payment and credit wallet' })
  verify(
    @CurrentUser('id') userId: string,
    @Param('reference') reference: string,
  ) {
    return this.payments.verify(userId, reference);
  }

  @Public()
  @Post('webhook')
  @ApiOperation({ summary: 'Paystack webhook receiver' })
  webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-paystack-signature') signature?: string,
  ) {
    return this.payments.handleWebhook(req.rawBody, signature);
  }

  @ApiBearerAuth('access-token')
  @Post('escrow/deposit')
  @ApiOperation({ summary: 'Move wallet funds into job escrow' })
  deposit(@CurrentUser('id') userId: string, @Body() dto: EscrowDepositDto) {
    return this.payments.escrowDeposit(userId, dto.jobId, dto.amount);
  }

  @ApiBearerAuth('access-token')
  @Post('escrow/release')
  @ApiOperation({ summary: 'Release job escrow to the accepted worker' })
  release(@CurrentUser('id') userId: string, @Body() dto: ReleaseEscrowDto) {
    return this.payments.releaseEscrow(userId, dto.jobId);
  }

  @ApiBearerAuth('access-token')
  @Post('withdraw')
  @ApiOperation({ summary: 'Request a withdrawal' })
  withdraw(@CurrentUser('id') userId: string, @Body() dto: WithdrawDto) {
    return this.payments.withdraw(userId, dto.amount);
  }

  @ApiBearerAuth('access-token')
  @Get('subscriptions')
  @ApiOperation({ summary: 'List my subscriptions' })
  subscriptions(@CurrentUser('id') userId: string) {
    return this.payments.subscriptions(userId);
  }

  @ApiBearerAuth('access-token')
  @Post('subscriptions')
  @ApiOperation({ summary: 'Start a Professional or Business subscription' })
  subscribe(@CurrentUser('id') userId: string, @Body() dto: SubscribeDto) {
    return this.payments.subscribe(userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Get('subscriptions/verify/:reference')
  @ApiOperation({ summary: 'Verify and activate a subscription' })
  verifySubscription(
    @CurrentUser('id') userId: string,
    @Param('reference') reference: string,
  ) {
    return this.payments.verifySubscription(userId, reference);
  }

  @ApiBearerAuth('access-token')
  @Post('jobs/:jobId/feature')
  @ApiOperation({ summary: 'Promote a job from wallet balance' })
  featureJob(
    @CurrentUser('id') userId: string,
    @Param('jobId') jobId: string,
    @Body() dto: FeatureJobDto,
  ) {
    return this.payments.featureJob(userId, jobId, dto.visibility as JobVisibility);
  }
}
