import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Between, In, MoreThan, Repository } from 'typeorm';
import {
  AccountType,
  Application,
  ApplicationStatus,
  Invoice,
  Job,
  JobStatus,
  JobVisibility,
  NotificationType,
  Subscription,
  SubscriptionPlan,
  SubscriptionStatus,
  Transaction,
  TransactionStatus,
  TransactionType,
  User,
  Wallet,
  WorkerProfile,
} from '../entities';
import { UpdateBankAccountDto } from './dto/payments.dto';
import { PaymentProvidersService } from './providers/payment-providers.service';
import { ClooveClient } from './providers/cloove.client';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';

export type PaySource = 'wallet' | 'card';
const PAID_PLANS = [SubscriptionPlan.PROFESSIONAL, SubscriptionPlan.BUSINESS];
const DAY = 24 * 60 * 60 * 1000;

function ref(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6).toString().padStart(6, '0')}`;
}

function monthStart(offset = 0) {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() + offset, 1);
}

@Injectable()
export class PaymentsService {
  constructor(
    @InjectRepository(Wallet) private readonly wallets: Repository<Wallet>,
    @InjectRepository(Transaction) private readonly transactionsRepo: Repository<Transaction>,
    @InjectRepository(Subscription) private readonly subscriptionsRepo: Repository<Subscription>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(Application) private readonly applications: Repository<Application>,
    @InjectRepository(Invoice) private readonly invoices: Repository<Invoice>,
    private readonly providers: PaymentProvidersService,
    private readonly cloove: ClooveClient,
    private readonly config: ConfigService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
  ) {}

  // ---------------------------------------------------------------- helpers

  private async ensureWallet(userId: string) {
    let wallet = await this.wallets.findOne({ where: { userId } });
    if (!wallet) wallet = await this.wallets.save(this.wallets.create({ userId }));
    return wallet;
  }

  /** Paystack returns the user here; only URLs on our own frontend are accepted. */
  private callbackUrl(requested?: string) {
    const frontend = (this.config.get<string>('FRONTEND_URL') || '').replace(/\/$/, '');
    if (requested && frontend && requested.startsWith(frontend)) return requested;
    return this.config.get<string>('PAYSTACK_CALLBACK_URL') || (frontend ? `${frontend}/payments/callback` : undefined);
  }

  private async customerFor(userId: string) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (!user.email && !user.phone) {
      throw new BadRequestException('Add an email address or phone number to your account to pay online');
    }
    return { name: user.fullName || undefined, email: user.email || undefined, phone: user.phone || undefined };
  }

  private titleFor(type: TransactionType) {
    const labels: Record<string, string> = {
      [TransactionType.DEPOSIT]: 'Trovia wallet top-up',
      [TransactionType.ESCROW_DEPOSIT]: 'Trovia escrow funding',
      [TransactionType.SUBSCRIPTION]: 'Trovia subscription',
      [TransactionType.FEATURED_LISTING]: 'Trovia job promotion',
      [TransactionType.APPRENTICESHIP_FEE]: 'Trovia apprenticeship fee',
    };
    return labels[type] || 'Trovia payment';
  }

  /** Returns the bank account users transfer money to for manual wallet top-ups. */
  receivingAccount() {
    return this.settings.get('payments.receivingAccount');
  }

  /** Starts a payment through the active provider adapter and records it as pending locally. */
  private async startCardPayment(params: {
    userId: string;
    type: TransactionType;
    amount: number;
    jobId?: string;
    apprenticeshipId?: string;
    metadata: Record<string, unknown>;
    callbackUrl?: string;
    bankTransfer?: boolean;
  }) {
    const adapter = await this.providers.active();
    if (adapter.id === 'manual' && !(await this.providers.isOnlineEnabled())) {
      throw new BadRequestException('Online payments are not available right now. Top up your wallet by bank transfer instead.');
    }
    const customer = await this.customerFor(params.userId);
    const reference = ref(params.type);
    const checkout = await adapter.createFunding({
      reference,
      amount: params.amount,
      currency: 'NGN',
      title: this.titleFor(params.type),
      description: `Trovia · ${params.type.toLowerCase().replace(/_/g, ' ')} · ${reference}`,
      customer,
      redirectUrl: this.callbackUrl(params.callbackUrl),
      metadata: { userId: params.userId, ...params.metadata },
    });
    let bankTransfer;
    if (params.bankTransfer) {
      if (!adapter.createBankTransfer) {
        throw new BadRequestException('Bank transfer is not available right now. Continue to payment to pay by card.');
      }
      bankTransfer = await adapter.createBankTransfer({
        reference,
        providerReference: checkout.providerReference,
        displayReference: checkout.providerDisplayReference,
        amount: params.amount,
        customer,
      });
    }
    await this.transactionsRepo.save(
      this.transactionsRepo.create({
        reference,
        userId: params.userId,
        jobId: params.jobId,
        apprenticeshipId: params.apprenticeshipId,
        type: params.type,
        status: TransactionStatus.PENDING,
        amount: params.amount,
        provider: adapter.id,
        providerRef: checkout.providerReference,
        metadata: {
          ...params.metadata,
          source: adapter.id,
          checkoutUrl: checkout.checkoutUrl,
          providerDisplayReference: checkout.providerDisplayReference,
          ...(bankTransfer ? { bankTransfer } : {}),
        },
      }),
    );
    return {
      reference,
      authorizationUrl: checkout.checkoutUrl,
      provider: adapter.id,
      accessCode: (checkout as any).accessCode,
      ...(bankTransfer ? { bankTransfer } : {}),
    };
  }

  /** Takes money from the wallet's spendable balance for an in-app payment. */
  private async debitWallet(userId: string, amount: number) {
    const wallet = await this.ensureWallet(userId);
    if (wallet.availableBalance < amount) {
      throw new BadRequestException(
        `Your wallet has ₦${wallet.availableBalance.toLocaleString()} available; ₦${amount.toLocaleString()} is needed`,
      );
    }
    wallet.availableBalance -= amount;
    wallet.balance -= amount;
    await this.wallets.save(wallet);
    return wallet;
  }

  private async creditWallet(userId: string, amount: number) {
    const wallet = await this.ensureWallet(userId);
    wallet.availableBalance += amount;
    wallet.balance += amount;
    return this.wallets.save(wallet);
  }

  // ---------------------------------------------------------------- wallet

  wallet(userId: string) {
    return this.ensureWallet(userId);
  }

  async transactions(
    userId: string,
    query: { page?: number; limit?: number; type?: TransactionType; status?: TransactionStatus } = {},
  ) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const where: any = { userId };
    if (query.type) where.type = query.type;
    if (query.status) where.status = query.status;
    const [items, total] = await this.transactionsRepo.findAndCount({
      where,
      relations: { job: true },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  /** Records a user's claim that they transferred money for a manual top-up. Admin verifies and credits the wallet. */
  async claimManualDeposit(userId: string, amount: number) {
    const minimum = await this.settings.get('payments.minimumDeposit');
    if (amount < minimum) throw new BadRequestException(`The minimum top-up is ₦${minimum.toLocaleString()}`);
    const reference = ref('DEPOSIT');
    const transaction = await this.transactionsRepo.save(
      this.transactionsRepo.create({
        reference,
        userId,
        type: TransactionType.DEPOSIT,
        status: TransactionStatus.PENDING,
        amount,
        provider: 'manual',
        metadata: { source: 'manual', claimedByUser: true },
      }),
    );
    await this.notify(userId, 'Top-up received', `We received your top-up claim of ₦${amount.toLocaleString()}. Your wallet is credited once we confirm the transfer.`);
    return transaction;
  }

  async fundWallet(userId: string, amount: number, callbackUrl?: string) {
    const minimum = await this.settings.get('payments.minimumDeposit');
    if (amount < minimum) throw new BadRequestException(`The minimum top-up is ₦${minimum.toLocaleString()}`);
    return this.startCardPayment({
      userId,
      type: TransactionType.DEPOSIT,
      amount,
      metadata: { purpose: 'wallet_funding' },
      callbackUrl,
    });
  }

  /** Top up by bank transfer: makes a payment link and returns a one-off account number to pay into. */
  async fundWalletBankTransfer(userId: string, amount: number, callbackUrl?: string) {
    const minimum = await this.settings.get('payments.minimumDeposit');
    if (amount < minimum) throw new BadRequestException(`The minimum top-up is ₦${minimum.toLocaleString()}`);
    return this.startCardPayment({
      userId,
      type: TransactionType.DEPOSIT,
      amount,
      metadata: { purpose: 'wallet_funding' },
      callbackUrl,
      bankTransfer: true,
    });
  }

  /** Pays an apprentice invoice from wallet or card. */
  async payInvoice(userId: string, invoiceId: string, source: PaySource = 'card', callbackUrl?: string) {
    const invoice = await this.invoices.findOne({ where: { id: invoiceId, userId } });
    if (!invoice) throw new NotFoundException('Invoice not found');
    const data = (invoice.data ?? {}) as any;
    if (data.status === 'PAID') throw new BadRequestException('Invoice already paid');
    const amount = Number(data.amount || 0);
    if (!amount) throw new BadRequestException('Invoice has no amount');

    if (source === 'wallet') {
      await this.debitWallet(userId, amount);
      const reference = ref('APPRENTICESHIP');
      await this.transactionsRepo.save(
        this.transactionsRepo.create({
          reference,
          userId,
          type: TransactionType.APPRENTICESHIP_FEE,
          status: TransactionStatus.SUCCESS,
          amount,
          provider: 'wallet',
          apprenticeshipId: invoice.apprenticeshipId,
          metadata: { source: 'wallet', invoiceId },
        }),
      );
      invoice.data = { ...data, status: 'PAID', paidAt: new Date().toISOString(), reference };
      await this.invoices.save(invoice);
      await this.notify(userId, 'Invoice paid', `₦${amount.toLocaleString()} paid for ${invoice.title}.`);
      return { status: TransactionStatus.SUCCESS };
    }
    return this.startCardPayment({
      userId,
      type: TransactionType.APPRENTICESHIP_FEE,
      amount,
      apprenticeshipId: invoice.apprenticeshipId,
      metadata: { purpose: 'apprentice_invoice', invoiceId },
      callbackUrl,
    });
  }

  /** Confirms a card payment the user just returned from. */
  async verify(userId: string, reference: string) {
    const transaction = await this.transactionsRepo.findOne({ where: { reference } });
    if (!transaction || transaction.userId !== userId) throw new NotFoundException('Payment not found');
    return this.settle(reference);
  }

  /**
   * Applies a card payment once Paystack confirms it. Safe to call more than once and from both the
   * browser return and the webhook: only a pending transaction is acted on.
   */
  async settle(reference: string) {
    const transaction = await this.transactionsRepo.findOne({ where: { reference } });
    if (!transaction) throw new NotFoundException('Payment not found');
    if (transaction.status !== TransactionStatus.PENDING) {
      return { status: transaction.status, type: transaction.type, transaction };
    }
    const adapter = await this.providers.forProvider(transaction.provider);
    const meta = (transaction.metadata ?? {}) as Record<string, any>;
    const data = await adapter.verifyFunding(transaction.providerRef || reference, {
      displayReference: meta.providerDisplayReference,
      reference: transaction.reference,
    });
    if (data.status !== 'SUCCESS') {
      if (data.status === 'FAILED') {
        transaction.status = TransactionStatus.FAILED;
        await this.transactionsRepo.save(transaction);
      }
      return { status: transaction.status, type: transaction.type, transaction, providerStatus: data.status };
    }
    if (data.amount != null && Math.round(data.amount) < Math.round(transaction.amount)) {
      throw new BadRequestException('The amount paid does not match this payment');
    }

    // Claim the transaction atomically so a webhook and a browser return cannot both apply it.
    const claimed = await this.transactionsRepo.update(
      { id: transaction.id, status: TransactionStatus.PENDING },
      { status: TransactionStatus.SUCCESS, providerRef: data.providerReference || transaction.providerRef || reference },
    );
    if (!claimed.affected) {
      const current = await this.transactionsRepo.findOne({ where: { id: transaction.id } });
      return { status: current?.status, type: transaction.type, transaction: current };
    }
    transaction.status = TransactionStatus.SUCCESS;

    switch (transaction.type) {
      case TransactionType.DEPOSIT:
        await this.creditWallet(transaction.userId, transaction.amount);
        await this.notify(transaction.userId, 'Wallet funded', `₦${transaction.amount.toLocaleString()} was added to your wallet.`);
        break;
      case TransactionType.ESCROW_DEPOSIT:
        await this.notify(transaction.userId, 'Escrow funded', `₦${transaction.amount.toLocaleString()} is now held safely for this job.`, { jobId: transaction.jobId });
        break;
      case TransactionType.SUBSCRIPTION:
        await this.activateSubscription(meta.subscriptionId);
        break;
      case TransactionType.FEATURED_LISTING:
        await this.applyPromotion(transaction.jobId, meta.visibility, meta.durationDays);
        break;
      case TransactionType.APPRENTICESHIP_FEE:
        if (meta.invoiceId) {
          const inv = await this.invoices.findOne({ where: { id: meta.invoiceId } });
          if (inv) {
            const d = (inv.data ?? {}) as any;
            inv.data = { ...d, status: 'PAID', paidAt: new Date().toISOString(), reference };
            await this.invoices.save(inv);
          }
        }
        await this.notify(transaction.userId, 'Invoice paid', `₦${transaction.amount.toLocaleString()} paid.`);
        break;
    }
    return { status: transaction.status, type: transaction.type, transaction };
  }

  async handleWebhook(rawBody: Buffer | undefined, signature?: string, payload?: any) {
    const valid = await this.paystackVerifySignature(rawBody, signature);
    if (!valid) throw new BadRequestException('Invalid signature');
    const reference = payload?.data?.reference;
    if (payload?.event === 'charge.success' && reference) {
      const known = await this.transactionsRepo.findOne({ where: { reference } });
      if (known) await this.settle(reference);
    }
    if ((payload?.event === 'transfer.success' || payload?.event === 'transfer.failed' || payload?.event === 'transfer.reversed') && reference) {
      const transaction = await this.transactionsRepo.findOne({ where: { reference } });
      if (transaction && transaction.status === TransactionStatus.PENDING) {
        const ok = payload.event === 'transfer.success';
        transaction.status = ok ? TransactionStatus.SUCCESS : TransactionStatus.FAILED;
        await this.transactionsRepo.save(transaction);
        if (!ok) {
          await this.creditWallet(transaction.userId, transaction.amount);
          await this.notify(transaction.userId, 'Withdrawal failed', `Your withdrawal of ₦${transaction.amount.toLocaleString()} did not go through, so the money is back in your wallet.`);
        } else {
          await this.notify(transaction.userId, 'Withdrawal sent', `₦${transaction.amount.toLocaleString()} has been sent to your bank account.`);
        }
      }
    }
    return { message: 'Webhook processed' };
  }

  /** Paystack webhook signature check (HMAC SHA512 over the raw body). */
  private async paystackVerifySignature(rawBody: Buffer | undefined, signature?: string) {
    const { createHmac, timingSafeEqual } = await import('crypto');
    const secret = this.config.get<string>('PAYSTACK_SECRET_KEY');
    if (!rawBody || !signature || !secret) return false;
    const hash = createHmac('sha512', secret).update(rawBody).digest('hex');
    const a = Buffer.from(hash);
    const b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** Moves a pending withdrawal to its final state once the provider confirms it. Safe to call twice. */
  async finalizeWithdrawal(transactionId: string, ok: boolean, meta?: Record<string, any>) {
    const transaction = await this.transactionsRepo.findOne({ where: { id: transactionId } });
    if (!transaction || transaction.status !== TransactionStatus.PENDING) return transaction;
    const claimed = await this.transactionsRepo.update(
      { id: transaction.id, status: TransactionStatus.PENDING },
      { status: ok ? TransactionStatus.SUCCESS : TransactionStatus.FAILED, metadata: { ...(transaction.metadata || {}), ...(meta || {}) } },
    );
    if (!claimed.affected) return this.transactionsRepo.findOne({ where: { id: transaction.id } });
    const amount = Number(transaction.amount);
    if (ok) {
      await this.notify(transaction.userId, 'Withdrawal sent', `₦${amount.toLocaleString()} has been sent to your bank account.`);
    } else {
      await this.creditWallet(transaction.userId, amount);
      await this.notify(transaction.userId, 'Withdrawal failed', `Your withdrawal of ₦${amount.toLocaleString()} did not go through, so the money is back in your wallet.`);
    }
    return this.transactionsRepo.findOne({ where: { id: transaction.id } });
  }

  /** Cloove webhook receiver: verifies the signature and settles the matching local transaction. */
  async handleClooveWebhook(rawBody: Buffer | undefined, signature: string | undefined, payload: any) {
    if (!(await this.cloove.verifyWebhook(rawBody, signature))) {
      throw new BadRequestException('Invalid signature');
    }
    const type = String(payload?.type || payload?.event || '');
    const data = payload?.data ?? {};
    if (type === 'payment.received') {
      const linkId = data.paymentLink?.id || data.metadata?.paymentLinkId || data.paymentLinkId;
      const linkReference = data.paymentLink?.reference || data.metadata?.paymentLinkReference;
      const pending = await this.transactionsRepo.find({
        where: { provider: 'cloove', status: TransactionStatus.PENDING },
        order: { createdAt: 'DESC' },
        take: 200,
      });
      const match = pending.find((t) => {
        const meta = (t.metadata ?? {}) as Record<string, any>;
        return (
          (linkId && (t.providerRef === linkId || meta.providerDisplayReference === linkId)) ||
          (linkReference && (meta.providerDisplayReference === linkReference || t.providerRef === linkReference))
        );
      });
      if (match) {
        try {
          await this.settle(match.reference);
        } catch {
          // The webhook is a notification; the admin sync/requery can settle it later if Cloove is slow.
        }
      }
      return { message: 'Webhook processed' };
    }
    if (type === 'wallet.withdrawal.completed' || type === 'wallet.withdrawal.failed') {
      const withdrawalId = data.metadata?.withdrawalId || data.entityId || data.withdrawalId || data.id;
      const externalReference = data.metadata?.externalReference || data.externalReference || data.reference;
      const pending = await this.transactionsRepo.find({
        where: { type: TransactionType.WITHDRAWAL, status: TransactionStatus.PENDING },
        order: { createdAt: 'DESC' },
        take: 200,
      });
      const match = pending.find(
        (t) => (withdrawalId && t.providerRef === withdrawalId) || (externalReference && (t.providerRef === externalReference || t.reference === externalReference)),
      );
      if (match) {
        await this.finalizeWithdrawal(match.id, type === 'wallet.withdrawal.completed', {
          webhookEvent: type,
          webhookEventId: payload?.id,
        });
      }
      return { message: 'Webhook processed' };
    }
    return { message: 'Webhook ignored' };
  }

  // ---------------------------------------------------------------- bank & withdrawals

  banks() {
    return this.providers.listBanks();
  }

  async resolveBankAccount(accountNumber: string, bankCode: string) {
    const resolved = await this.providers.resolveAccount(accountNumber, bankCode);
    return {
      accountNumber: resolved.accountNumber || accountNumber,
      accountName: resolved.accountName,
      bankCode,
    };
  }

  async updateBankAccount(userId: string, dto: UpdateBankAccountDto) {
    const adapter = await this.providers.active();
    const wallet = await this.ensureWallet(userId);
    const resolved = await this.providers.resolveAccount(dto.accountNumber, dto.bankCode);
    const accountName = dto.accountName || resolved.accountName;
    if (!accountName) throw new BadRequestException('Could not confirm the account name for this bank account');
    const banks: { name: string; code: string }[] = await adapter.listBanks().catch(() => [] as { name: string; code: string }[]);
    const bankName = dto.bankName || banks.find((b) => String(b.code) === String(dto.bankCode))?.name || dto.bankCode;
    const payout = await adapter.ensurePayoutAccount(wallet, {
      bankName,
      bankCode: dto.bankCode,
      accountNumber: dto.accountNumber,
      accountName,
      existingPayoutAccountId: wallet.payoutProvider === adapter.id ? wallet.payoutAccountId : undefined,
    });
    wallet.bankName = bankName;
    wallet.bankCode = dto.bankCode;
    wallet.accountNumber = dto.accountNumber;
    wallet.accountName = payout.accountName || accountName;
    wallet.payoutProvider = adapter.id;
    wallet.payoutAccountId = payout.payoutAccountId;
    if (adapter.id === 'paystack') wallet.recipientCode = payout.payoutAccountId;
    await this.wallets.save(wallet);
    return {
      bankName: wallet.bankName,
      bankCode: wallet.bankCode,
      accountNumber: wallet.accountNumber,
      accountName: wallet.accountName,
      provider: wallet.payoutProvider,
    };
  }

  async withdraw(userId: string, amount: number) {
    const adapter = await this.providers.active();
    if (adapter.id === 'manual') {
      throw new BadRequestException('Bank payouts are not available right now. Contact support to arrange a payout.');
    }
    const minimum = await this.settings.get('payments.minimumWithdrawal');
    if (amount < minimum) throw new BadRequestException(`The minimum withdrawal is ₦${minimum.toLocaleString()}`);
    const wallet = await this.ensureWallet(userId);
    if (wallet.availableBalance < amount) throw new BadRequestException('Insufficient available balance');
    const hasAccount =
      (adapter.id === 'paystack' && !!wallet.recipientCode) ||
      (wallet.payoutProvider === adapter.id && !!wallet.payoutAccountId);
    if (!hasAccount) {
      throw new BadRequestException(
        wallet.accountNumber ? 'Save your bank account again to enable withdrawals with the current provider.' : 'Add a bank account before withdrawing',
      );
    }

    const reference = ref('WITHDRAWAL');
    // The provider is asked first: if it refuses, nothing has left the wallet.
    const transfer = await adapter.initiateWithdrawal({
      reference,
      amount,
      currency: wallet.currency || 'NGN',
      payoutAccountId: wallet.payoutProvider === adapter.id ? wallet.payoutAccountId : undefined,
      recipientCode: wallet.recipientCode,
    });
    await this.debitWallet(userId, amount);
    const transaction = await this.transactionsRepo.save(
      this.transactionsRepo.create({
        reference,
        userId,
        type: TransactionType.WITHDRAWAL,
        status: transfer.status === 'SUCCESS' ? TransactionStatus.SUCCESS : transfer.status === 'FAILED' ? TransactionStatus.FAILED : TransactionStatus.PENDING,
        amount,
        provider: adapter.id,
        providerRef: transfer.providerRef,
        metadata: {
          source: adapter.id,
          bank: wallet.bankCode,
          bankName: wallet.bankName,
          account: wallet.accountNumber?.slice(-4),
        },
      }),
    );
    if (transfer.status === 'FAILED') {
      await this.creditWallet(userId, amount);
      await this.notify(userId, 'Withdrawal failed', `Your withdrawal of ₦${amount.toLocaleString()} did not go through, so the money is back in your wallet.`);
      return { message: 'Withdrawal failed', transaction };
    }
    await this.notify(userId, 'Withdrawal started', `₦${amount.toLocaleString()} is on its way to your bank account.`);
    return { message: 'Withdrawal initiated', transaction };
  }

  // ---------------------------------------------------------------- escrow

  private async ownedJob(clientId: string, jobId: string) {
    const job = await this.jobs.findOne({ where: { id: jobId } });
    if (!job) throw new NotFoundException('Job not found');
    if (job.clientId !== clientId) throw new ForbiddenException('Not your job');
    return job;
  }

  /** Successful escrow deposits for a job minus what has been paid out or refunded. */
  async escrowHeld(jobId: string) {
    const rows = await this.transactionsRepo.find({ where: { jobId, status: TransactionStatus.SUCCESS } });
    let deposited = 0;
    let released = 0;
    let refunded = 0;
    for (const t of rows) {
      const amount = Number(t.amount);
      if (t.type === TransactionType.ESCROW_DEPOSIT) deposited += amount;
      if (t.type === TransactionType.ESCROW_RELEASE || t.type === TransactionType.COMMISSION) released += amount;
      if (t.type === TransactionType.REFUND) refunded += amount;
    }
    return { deposited, released, refunded, held: deposited - released - refunded };
  }

  async escrowSummary(userId: string, accountType: string, jobId: string) {
    const job = await this.jobs.findOne({ where: { id: jobId } });
    if (!job) throw new NotFoundException('Job not found');
    if (job.clientId !== userId && accountType !== AccountType.ADMIN) {
      const hired = await this.applications.findOne({ where: { jobId, workerId: userId, status: ApplicationStatus.ACCEPTED } });
      if (!hired) throw new ForbiddenException('Not your job');
    }
    return this.escrowHeld(jobId);
  }

  async escrowDeposit(clientId: string, jobId: string, amount: number, source: PaySource = 'card', callbackUrl?: string) {
    const job = await this.ownedJob(clientId, jobId);
    if ([JobStatus.COMPLETED, JobStatus.CANCELLED, JobStatus.ARCHIVED].includes(job.status)) {
      throw new BadRequestException('This job is closed');
    }
    if (source === 'wallet') {
      await this.debitWallet(clientId, amount);
      const transaction = await this.transactionsRepo.save(
        this.transactionsRepo.create({
          reference: ref('ESCROW'),
          userId: clientId,
          jobId,
          type: TransactionType.ESCROW_DEPOSIT,
          status: TransactionStatus.SUCCESS,
          amount,
          provider: 'wallet',
          metadata: { source: 'wallet' },
        }),
      );
      await this.notify(clientId, 'Escrow funded', `₦${amount.toLocaleString()} from your wallet is now held for ${job.title}.`, { jobId });
      return { status: TransactionStatus.SUCCESS, transaction, escrow: await this.escrowHeld(jobId) };
    }
    return this.startCardPayment({
      userId: clientId,
      type: TransactionType.ESCROW_DEPOSIT,
      amount,
      jobId,
      metadata: { purpose: 'escrow' },
      callbackUrl,
    });
  }

  /** Commission depends on the worker's plan: paid plans get the reduced rate. */
  private async commissionRateFor(workerId: string) {
    const plan = await this.planFor(workerId);
    return PAID_PLANS.includes(plan)
      ? this.settings.get('fees.reducedCommissionRate')
      : this.settings.get('fees.commissionRate');
  }

  /**
   * Pays a hired worker out of the job's escrow. When the worker or amount is not given, they come
   * from the job's single accepted application and the unreleased escrow.
   */
  async releaseEscrow(clientId: string, jobId: string, workerId?: string, amount?: number) {
    const job = await this.ownedJob(clientId, jobId);
    const accepted = await this.applications.find({ where: { jobId, status: ApplicationStatus.ACCEPTED } });
    if (!accepted.length) throw new BadRequestException('Accept a worker before releasing payment');
    if (workerId) {
      if (!accepted.some((a) => a.workerId === workerId)) throw new BadRequestException('That worker was not hired for this job');
    } else {
      if (accepted.length > 1) throw new BadRequestException('Choose which hired worker to pay');
      workerId = accepted[0].workerId;
    }

    const { held } = await this.escrowHeld(jobId);
    const gross = amount ?? held;
    if (gross <= 0) throw new BadRequestException('There are no escrow funds to release for this job');
    if (gross > held) throw new BadRequestException('Release amount exceeds funds held in escrow');

    const rate = await this.commissionRateFor(workerId);
    const commission = Math.round(gross * rate);
    const workerAmount = gross - commission;

    await this.creditWallet(workerId, workerAmount);
    await this.users.manager.increment(WorkerProfile, { userId: workerId }, 'totalEarnings', workerAmount);
    const stamp = Date.now();
    await this.transactionsRepo.save([
      this.transactionsRepo.create({
        reference: `ESCROW-RELEASE-${stamp}-${workerId.slice(0, 6)}`,
        userId: workerId,
        jobId,
        type: TransactionType.ESCROW_RELEASE,
        status: TransactionStatus.SUCCESS,
        amount: workerAmount,
        provider: 'escrow',
        metadata: { gross, commission, rate, clientId },
      }),
      this.transactionsRepo.create({
        reference: `COMMISSION-${stamp}-${workerId.slice(0, 6)}`,
        userId: clientId,
        jobId,
        type: TransactionType.COMMISSION,
        status: TransactionStatus.SUCCESS,
        amount: commission,
        provider: 'escrow',
        metadata: { workerId, rate },
      }),
    ]);
    await this.notify(workerId, 'Payment released', `₦${workerAmount.toLocaleString()} for ${job.title} is now in your wallet.`, { jobId });
    return { workerAmount, commission, rate };
  }

  /** Returns unreleased escrow to the client's wallet, e.g. when a job is cancelled. */
  async refundEscrow(clientId: string, jobId: string) {
    const job = await this.ownedJob(clientId, jobId);
    if (job.status === JobStatus.IN_PROGRESS) {
      throw new BadRequestException('A job in progress cannot be refunded. Cancel it or open a dispute first.');
    }
    const { held } = await this.escrowHeld(jobId);
    if (held <= 0) throw new BadRequestException('There are no escrow funds to refund');
    const transaction = await this.transactionsRepo.save(
      this.transactionsRepo.create({
        reference: ref('REFUND'),
        userId: clientId,
        jobId,
        type: TransactionType.REFUND,
        status: TransactionStatus.SUCCESS,
        amount: held,
        provider: 'escrow',
      }),
    );
    await this.creditWallet(clientId, held);
    await this.notify(clientId, 'Escrow refunded', `₦${held.toLocaleString()} for ${job.title} is back in your wallet.`, { jobId });
    return transaction;
  }

  // ---------------------------------------------------------------- subscriptions

  async plans(userId?: string) {
    const prices = await this.settings.get('plans.prices');
    const current = userId ? await this.currentSubscription(userId) : null;
    return {
      plans: [
        { plan: SubscriptionPlan.FREE, price: 0 },
        ...PAID_PLANS.map((plan) => ({ plan, price: prices[plan] ?? 0 })),
      ],
      freeApplicationLimit: await this.settings.get('plans.freeApplicationLimit'),
      commissionRate: await this.settings.get('fees.commissionRate'),
      reducedCommissionRate: await this.settings.get('fees.reducedCommissionRate'),
      promotionPrices: await this.settings.get('fees.promotionPrices'),
      promotionDays: await this.settings.get('fees.promotionDays'),
      minimumDeposit: await this.settings.get('payments.minimumDeposit'),
      minimumWithdrawal: await this.settings.get('payments.minimumWithdrawal'),
      cardPaymentsEnabled: await this.providers.isOnlineEnabled(),
      activeProvider: (await this.providers.active()).id,
      current,
    };
  }

  /** The active paid subscription, if any; lapsed ones are marked expired on the way. */
  async currentSubscription(userId: string) {
    const active = await this.subscriptionsRepo.find({ where: { userId, status: SubscriptionStatus.ACTIVE }, order: { endsAt: 'DESC' } });
    const now = Date.now();
    for (const sub of active) {
      if (sub.endsAt && sub.endsAt.getTime() < now) {
        sub.status = SubscriptionStatus.EXPIRED;
        await this.subscriptionsRepo.save(sub);
      }
    }
    return active.find((s) => !s.endsAt || s.endsAt.getTime() >= now) ?? null;
  }

  async planFor(userId: string) {
    return (await this.currentSubscription(userId))?.plan ?? SubscriptionPlan.FREE;
  }

  subscriptions(userId: string) {
    return this.subscriptionsRepo.find({ where: { userId }, order: { createdAt: 'DESC' } });
  }

  async subscribe(userId: string, plan: SubscriptionPlan, source: PaySource = 'card', callbackUrl?: string) {
    if (!PAID_PLANS.includes(plan)) throw new BadRequestException('Choose the Professional or Business plan');
    const prices = await this.settings.get('plans.prices');
    const amount = prices[plan];
    if (!amount) throw new BadRequestException('This plan is not available right now');

    const subscription = await this.subscriptionsRepo.save(
      this.subscriptionsRepo.create({ userId, plan, status: SubscriptionStatus.PENDING, amount }),
    );
    if (source === 'wallet') {
      await this.debitWallet(userId, amount);
      const reference = ref('SUBSCRIPTION');
      subscription.providerRef = reference;
      await this.subscriptionsRepo.save(subscription);
      await this.transactionsRepo.save(
        this.transactionsRepo.create({
          reference,
          userId,
          type: TransactionType.SUBSCRIPTION,
          status: TransactionStatus.SUCCESS,
          amount,
          provider: 'wallet',
          metadata: { plan, subscriptionId: subscription.id, source: 'wallet' },
        }),
      );
      return { status: TransactionStatus.SUCCESS, subscription: await this.activateSubscription(subscription.id) };
    }
    // Use an in-app one-time bank transfer account when the provider supports it,
    // so the user pays without leaving Trovia.
    const adapter = await this.providers.active();
    const checkout = await this.startCardPayment({
      userId,
      type: TransactionType.SUBSCRIPTION,
      amount,
      metadata: { plan, subscriptionId: subscription.id },
      callbackUrl,
      bankTransfer: !!adapter.createBankTransfer,
    });
    subscription.providerRef = checkout.reference;
    await this.subscriptionsRepo.save(subscription);
    return checkout;
  }

  /** Starts a paid month; renewing early adds the month on after the current one ends. */
  private async activateSubscription(subscriptionId?: string) {
    if (!subscriptionId) return null;
    const subscription = await this.subscriptionsRepo.findOne({ where: { id: subscriptionId } });
    if (!subscription || subscription.status === SubscriptionStatus.ACTIVE) return subscription;
    const current = await this.currentSubscription(subscription.userId);
    const start = current?.endsAt && current.plan === subscription.plan ? current.endsAt : new Date();
    if (current && current.plan !== subscription.plan) {
      current.status = SubscriptionStatus.CANCELLED;
      await this.subscriptionsRepo.save(current);
    }
    subscription.status = SubscriptionStatus.ACTIVE;
    subscription.startsAt = start;
    subscription.endsAt = new Date(start.getTime() + 30 * DAY);
    await this.subscriptionsRepo.save(subscription);
    // Featured placement in worker search lasts as long as the plan.
    await this.users.manager.update(WorkerProfile, { userId: subscription.userId }, { featuredUntil: subscription.endsAt });
    await this.notify(subscription.userId, 'Plan activated', `Your ${subscription.plan.toLowerCase()} plan is active until ${subscription.endsAt.toDateString()}.`);
    return subscription;
  }

  /** Gives a new worker a free trial of a paid plan; after it ends they fall back to the free plan. */
  async startTrial(userId: string) {
    const trialDays = await this.settings.get('plans.trialDays');
    if (!trialDays || trialDays <= 0) return null;
    const existing = await this.currentSubscription(userId);
    if (existing) return existing;
    const plan = SubscriptionPlan.PROFESSIONAL;
    const subscription = await this.subscriptionsRepo.save(
      this.subscriptionsRepo.create({
        userId,
        plan,
        status: SubscriptionStatus.ACTIVE,
        amount: 0,
        startsAt: new Date(),
        endsAt: new Date(Date.now() + trialDays * DAY),
      }),
    );
    await this.users.manager.update(WorkerProfile, { userId }, { featuredUntil: subscription.endsAt });
    await this.notify(userId, 'Trial started', `Your ${plan.toLowerCase()} trial is active until ${subscription.endsAt.toDateString()}.`);
    return subscription;
  }

  // ---------------------------------------------------------------- promotions

  async featureJob(userId: string, jobId: string, visibility: JobVisibility, durationDays?: number, source: PaySource = 'card', callbackUrl?: string) {
    const job = await this.ownedJob(userId, jobId);
    if (visibility === JobVisibility.STANDARD) throw new BadRequestException('Choose a promotion type');
    if (job.status !== JobStatus.OPEN) throw new BadRequestException('Only an open job can be promoted');
    const prices = await this.settings.get('fees.promotionPrices');
    const amount = prices[visibility];
    if (!amount) throw new BadRequestException('This promotion is not available');
    const days = durationDays ?? (await this.settings.get('fees.promotionDays'));
    const metadata = { purpose: 'promotion', visibility, durationDays: days };

    if (source === 'wallet') {
      await this.debitWallet(userId, amount);
      await this.transactionsRepo.save(
        this.transactionsRepo.create({
          reference: ref('FEATURED'),
          userId,
          jobId,
          type: TransactionType.FEATURED_LISTING,
          status: TransactionStatus.SUCCESS,
          amount,
          provider: 'wallet',
          metadata: { ...metadata, source: 'wallet' },
        }),
      );
      return { status: TransactionStatus.SUCCESS, job: await this.applyPromotion(jobId, visibility, days) };
    }
    return this.startCardPayment({ userId, type: TransactionType.FEATURED_LISTING, amount, jobId, metadata, callbackUrl });
  }

  private async applyPromotion(jobId?: string, visibility?: string, durationDays?: number) {
    if (!jobId) return null;
    const job = await this.jobs.findOne({ where: { id: jobId } });
    if (!job) return null;
    const v = (visibility as JobVisibility) || JobVisibility.FEATURED;
    const from = job.promotionExpiresAt && job.promotionExpiresAt.getTime() > Date.now() ? job.promotionExpiresAt.getTime() : Date.now();
    job.visibility = v;
    job.isFeatured = v === JobVisibility.FEATURED || job.isFeatured;
    job.isUrgent = v === JobVisibility.URGENT || job.isUrgent;
    job.isSponsored = v === JobVisibility.SPONSORED || job.isSponsored;
    job.promotionExpiresAt = new Date(from + (durationDays || 7) * DAY);
    await this.jobs.save(job);
    await this.notify(job.clientId, 'Job promoted', `${job.title} is now ${v.toLowerCase()} until ${job.promotionExpiresAt.toDateString()}.`, { jobId });
    return job;
  }

  // ---------------------------------------------------------------- summaries

  private async monthlySeries(userId: string, types: TransactionType[], months = 6) {
    const since = monthStart(-(months - 1));
    const rows = await this.transactionsRepo.find({
      where: { userId, type: In(types), status: TransactionStatus.SUCCESS, createdAt: MoreThan(since) },
      select: { amount: true, createdAt: true },
    });
    const buckets = Array.from({ length: months }, (_, i) => {
      const d = monthStart(-(months - 1) + i);
      return { month: d.toISOString().slice(0, 7), label: d.toLocaleString('en-GB', { month: 'short' }), amount: 0, count: 0 };
    });
    for (const r of rows) {
      const key = new Date(r.createdAt).toISOString().slice(0, 7);
      const b = buckets.find((x) => x.month === key);
      if (b) {
        b.amount += Number(r.amount);
        b.count += 1;
      }
    }
    return buckets;
  }

  private async sum(where: any) {
    const rows = await this.transactionsRepo.find({ where: { ...where, status: TransactionStatus.SUCCESS }, select: { amount: true } });
    return rows.reduce((n, r) => n + Number(r.amount), 0);
  }

  /** Worker: what they have earned, this month vs last, and money still held for their active jobs. */
  async earnings(workerId: string) {
    const releaseType = { userId: workerId, type: TransactionType.ESCROW_RELEASE };
    const [lifetime, thisMonth, lastMonth, wallet, series, plan] = await Promise.all([
      this.sum(releaseType),
      this.sum({ ...releaseType, createdAt: MoreThan(monthStart()) }),
      this.sum({ ...releaseType, createdAt: Between(monthStart(-1), monthStart()) }),
      this.ensureWallet(workerId),
      this.monthlySeries(workerId, [TransactionType.ESCROW_RELEASE]),
      this.planFor(workerId),
    ]);
    const hired = await this.applications.find({ where: { workerId, status: ApplicationStatus.ACCEPTED }, relations: { job: true } });
    let pending = 0;
    for (const app of hired) {
      if (app.job?.status === JobStatus.IN_PROGRESS) {
        const { held } = await this.escrowHeld(app.jobId);
        pending += held;
      }
    }
    const withdrawn = await this.sum({ userId: workerId, type: TransactionType.WITHDRAWAL });
    return { lifetime, thisMonth, lastMonth, pendingInEscrow: pending, withdrawn, wallet, series, plan, commissionRate: await this.commissionRateFor(workerId) };
  }

  /** Client: what they have spent and what is sitting in escrow across their jobs. */
  async spending(clientId: string) {
    const spendTypes = [TransactionType.ESCROW_DEPOSIT, TransactionType.SUBSCRIPTION, TransactionType.FEATURED_LISTING];
    const [lifetime, thisMonth, wallet, series] = await Promise.all([
      this.sum({ userId: clientId, type: In(spendTypes) }),
      this.sum({ userId: clientId, type: In(spendTypes), createdAt: MoreThan(monthStart()) }),
      this.ensureWallet(clientId),
      this.monthlySeries(clientId, spendTypes),
    ]);
    const jobs = await this.jobs.find({ where: { clientId }, select: { id: true } });
    let inEscrow = 0;
    for (const job of jobs) inEscrow += (await this.escrowHeld(job.id)).held;
    const refunded = await this.sum({ userId: clientId, type: TransactionType.REFUND });
    return { lifetime, thisMonth, inEscrow, refunded, wallet, series };
  }

  private notify(userId: string, title: string, body: string, data?: Record<string, unknown>) {
    return this.notifications.create(userId, { type: NotificationType.PAYMENT, title, body, data });
  }
}
