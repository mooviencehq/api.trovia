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
import { PaystackService } from './paystack.service';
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
    private readonly paystack: PaystackService,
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

  private async emailFor(userId: string) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (!user.email) throw new BadRequestException('Add an email address to your account to pay by card');
    return user.email;
  }

  /** Returns the bank account users transfer money to for manual wallet top-ups. */
  receivingAccount() {
    return this.settings.get('payments.receivingAccount');
  }

  /** Starts a Paystack checkout and records it as a pending transaction. */
  private async startCardPayment(params: {
    userId: string;
    type: TransactionType;
    amount: number;
    jobId?: string;
    apprenticeshipId?: string;
    metadata: Record<string, unknown>;
    callbackUrl?: string;
  }) {
    if (!this.config.get<string>('PAYSTACK_SECRET_KEY')) {
      throw new BadRequestException('Card payments are not available right now. Top up your wallet by bank transfer instead.');
    }
    const email = await this.emailFor(params.userId);
    const reference = ref(params.type);
    const init = await this.paystack.initialize({
      email,
      amountKobo: Math.round(params.amount * 100),
      reference,
      callbackUrl: this.callbackUrl(params.callbackUrl),
      metadata: { userId: params.userId, ...params.metadata },
    });
    await this.transactionsRepo.save(
      this.transactionsRepo.create({
        reference,
        userId: params.userId,
        jobId: params.jobId,
        apprenticeshipId: params.apprenticeshipId,
        type: params.type,
        status: TransactionStatus.PENDING,
        amount: params.amount,
        provider: 'paystack',
        providerRef: init.reference,
        metadata: { ...params.metadata, source: 'card' },
      }),
    );
    return { reference, authorizationUrl: init.authorization_url, accessCode: init.access_code };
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
    const data = await this.paystack.verify(reference);
    if (data.status !== 'success') {
      if (['failed', 'abandoned', 'reversed'].includes(data.status)) {
        transaction.status = TransactionStatus.FAILED;
        await this.transactionsRepo.save(transaction);
      }
      return { status: transaction.status, type: transaction.type, transaction, providerStatus: data.status };
    }
    if (Math.round(data.amount) < Math.round(transaction.amount * 100)) {
      throw new BadRequestException('The amount paid does not match this payment');
    }

    // Claim the transaction atomically so a webhook and a browser return cannot both apply it.
    const claimed = await this.transactionsRepo.update(
      { id: transaction.id, status: TransactionStatus.PENDING },
      { status: TransactionStatus.SUCCESS, providerRef: data.reference },
    );
    if (!claimed.affected) {
      const current = await this.transactionsRepo.findOne({ where: { id: transaction.id } });
      return { status: current?.status, type: transaction.type, transaction: current };
    }
    transaction.status = TransactionStatus.SUCCESS;
    const meta = (transaction.metadata ?? {}) as Record<string, any>;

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
    if (!this.paystack.verifySignature(rawBody, signature)) throw new BadRequestException('Invalid signature');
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

  // ---------------------------------------------------------------- bank & withdrawals

  banks() {
    if (!this.config.get<string>('PAYSTACK_SECRET_KEY')) return Promise.resolve([]);
    return this.paystack.listBanks();
  }

  async updateBankAccount(userId: string, dto: UpdateBankAccountDto) {
    if (!this.config.get<string>('PAYSTACK_SECRET_KEY')) {
      throw new BadRequestException('Bank accounts can only be saved when payouts are enabled.');
    }
    const wallet = await this.ensureWallet(userId);
    const resolved = await this.paystack.resolveAccount(dto.accountNumber, dto.bankCode);
    const accountName = resolved.account_name || dto.accountName;
    if (!accountName) throw new BadRequestException('Could not confirm the account name for this bank account');
    const recipient = await this.paystack.createTransferRecipient({ name: accountName, accountNumber: dto.accountNumber, bankCode: dto.bankCode });
    wallet.bankCode = dto.bankCode;
    wallet.accountNumber = dto.accountNumber;
    wallet.accountName = accountName;
    wallet.recipientCode = recipient.recipient_code;
    await this.wallets.save(wallet);
    return { bankCode: wallet.bankCode, accountNumber: wallet.accountNumber, accountName: wallet.accountName };
  }

  async withdraw(userId: string, amount: number) {
    if (!this.config.get<string>('PAYSTACK_SECRET_KEY')) {
      throw new BadRequestException('Bank payouts are not available right now. Contact support to arrange a payout.');
    }
    const minimum = await this.settings.get('payments.minimumWithdrawal');
    if (amount < minimum) throw new BadRequestException(`The minimum withdrawal is ₦${minimum.toLocaleString()}`);
    const wallet = await this.ensureWallet(userId);
    if (wallet.availableBalance < amount) throw new BadRequestException('Insufficient available balance');
    if (!wallet.recipientCode) throw new BadRequestException('Add a bank account before withdrawing');

    const reference = ref('WITHDRAWAL');
    // Paystack is asked first: if it refuses, nothing has left the wallet.
    const transfer = await this.paystack.initiateTransfer({
      amountKobo: Math.round(amount * 100),
      recipientCode: wallet.recipientCode,
      reference,
      reason: 'Trovia withdrawal',
    });
    await this.debitWallet(userId, amount);
    const transaction = await this.transactionsRepo.save(
      this.transactionsRepo.create({
        reference,
        userId,
        type: TransactionType.WITHDRAWAL,
        status: transfer.status === 'success' ? TransactionStatus.SUCCESS : TransactionStatus.PENDING,
        amount,
        provider: 'paystack',
        providerRef: transfer.transfer_code || transfer.reference,
        metadata: { bank: wallet.bankCode, account: wallet.accountNumber?.slice(-4) },
      }),
    );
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
      cardPaymentsEnabled: !!this.config.get<string>('PAYSTACK_SECRET_KEY'),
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
    const checkout = await this.startCardPayment({
      userId,
      type: TransactionType.SUBSCRIPTION,
      amount,
      metadata: { plan, subscriptionId: subscription.id },
      callbackUrl,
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
