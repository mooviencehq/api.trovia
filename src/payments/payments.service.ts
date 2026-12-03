import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Job, JobVisibility, Subscription, SubscriptionPlan, SubscriptionStatus, Transaction, TransactionStatus, TransactionType, User, Wallet } from '../entities';
import {
  CreateSubscriptionDto,
  FeaturedListingDto,
  FundWalletDto,
  UpdateBankAccountDto,
  WithdrawDto,
} from './dto/payments.dto';
import { PaystackService } from './paystack.service';
import { ConfigService } from '@nestjs/config';
import { NotificationsService } from '../notifications/notifications.service';

const TRANSACTION_RELATIONS = ['user', 'job'];

@Injectable()
export class PaymentsService {
  constructor(
    @InjectRepository(Wallet) private readonly wallets: Repository<Wallet>,
    @InjectRepository(Transaction) private readonly transactions: Repository<Transaction>,
    @InjectRepository(Subscription) private readonly subscriptions: Repository<Subscription>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    private readonly paystack: PaystackService,
    private readonly config: ConfigService,
    private readonly notifications: NotificationsService,
  ) {}

  private async ensureWallet(userId: string) {
    let wallet = await this.wallets.findOne({ where: { userId } });
    if (!wallet) {
      wallet = await this.wallets.save(this.wallets.create({ userId }));
    }
    return wallet;
  }

  async fundWallet(userId: string, dto: FundWalletDto) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user?.email) throw new BadRequestException('User email is required for payment');
    const reference = `WALLET-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const callbackUrl = this.config.get<string>('PAYSTACK_CALLBACK_URL');
    const init = await this.paystack.initialize({
      email: user.email,
      amountKobo: Math.round(dto.amount * 100),
      reference,
      callbackUrl,
      metadata: { userId, purpose: 'wallet_funding' },
    });
    await this.transactions.save(
      this.transactions.create({
        reference,
        userId,
        type: TransactionType.DEPOSIT,
        status: TransactionStatus.PENDING,
        amount: dto.amount,
        providerRef: init.reference,
        metadata: { purpose: 'wallet_funding' },
      }),
    );
    return { reference, authorizationUrl: init.authorization_url, accessCode: init.access_code };
  }

  async verifyFunding(reference: string, userId: string) {
    const transaction = await this.transactions.findOne({ where: { reference, userId } });
    if (!transaction) throw new NotFoundException('Transaction not found');
    const data = await this.paystack.verify(reference);
    if (data.status !== 'success') {
      transaction.status = TransactionStatus.FAILED;
      await this.transactions.save(transaction);
      throw new BadRequestException('Payment not successful');
    }
    transaction.status = TransactionStatus.SUCCESS;
    transaction.providerRef = data.reference;
    await this.transactions.save(transaction);

    const wallet = await this.ensureWallet(userId);
    wallet.balance += transaction.amount;
    wallet.availableBalance += transaction.amount;
    await this.wallets.save(wallet);

    await this.notifications.create(userId, {
      type: 'PAYMENT',
      title: 'Wallet funded',
      body: `Your wallet has been credited with NGN ${transaction.amount.toLocaleString()}`,
    });

    return { message: 'Wallet funded successfully', wallet };
  }

  async wallet(userId: string) {
    return this.ensureWallet(userId);
  }

  async updateBankAccount(userId: string, dto: UpdateBankAccountDto) {
    const wallet = await this.ensureWallet(userId);
    const resolved = await this.paystack.resolveAccount(dto.accountNumber, dto.bankCode);
    wallet.bankCode = dto.bankCode;
    wallet.accountNumber = dto.accountNumber;
    wallet.accountName = resolved.account_name || dto.accountName;
    const recipient = await this.paystack.createTransferRecipient({
      name: wallet.accountName,
      accountNumber: dto.accountNumber,
      bankCode: dto.bankCode,
    });
    wallet.recipientCode = recipient.recipient_code;
    await this.wallets.save(wallet);
    return {
      bankCode: wallet.bankCode,
      accountNumber: wallet.accountNumber,
      accountName: wallet.accountName,
      recipientCode: wallet.recipientCode,
    };
  }

  async withdraw(userId: string, dto: WithdrawDto) {
    const wallet = await this.ensureWallet(userId);
    if (wallet.availableBalance < dto.amount) {
      throw new BadRequestException('Insufficient available balance');
    }
    if (!wallet.recipientCode) {
      throw new BadRequestException('Add a bank account before withdrawing');
    }

    const reference = `WITHDRAWAL-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const transfer = await this.paystack.initiateTransfer({
      amountKobo: Math.round(dto.amount * 100),
      recipientCode: wallet.recipientCode,
      reference,
      reason: 'Trovia withdrawal',
    });

    wallet.availableBalance -= dto.amount;
    wallet.balance -= dto.amount;
    await this.wallets.save(wallet);

    const transaction = await this.transactions.save(
      this.transactions.create({
        reference,
        userId,
        type: TransactionType.WITHDRAWAL,
        status: TransactionStatus.PENDING,
        amount: dto.amount,
        providerRef: transfer.transfer_code || transfer.reference,
        metadata: { recipientCode: wallet.recipientCode },
      }),
    );

    await this.notifications.create(userId, {
      type: 'PAYMENT',
      title: 'Withdrawal initiated',
      body: `Withdrawal of NGN ${dto.amount.toLocaleString()} has been initiated`,
    });

    return { message: 'Withdrawal initiated', transaction, transfer };
  }

  async escrowDeposit(clientId: string, jobId: string, amount: number) {
    const job = await this.jobs.findOne({ where: { id: jobId } });
    if (!job || job.clientId !== clientId) throw new NotFoundException('Job not found');
    const reference = `ESCROW-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const user = await this.users.findOne({ where: { id: clientId } });
    if (!user?.email) throw new BadRequestException('User email is required');

    const init = await this.paystack.initialize({
      email: user.email,
      amountKobo: Math.round(amount * 100),
      reference,
      callbackUrl: this.config.get<string>('PAYSTACK_CALLBACK_URL'),
      metadata: { clientId, jobId, purpose: 'escrow' },
    });

    await this.transactions.save(
      this.transactions.create({
        reference,
        userId: clientId,
        jobId,
        type: TransactionType.ESCROW_DEPOSIT,
        status: TransactionStatus.PENDING,
        amount,
        metadata: { purpose: 'escrow' },
      }),
    );

    return { reference, authorizationUrl: init.authorization_url, accessCode: init.access_code };
  }

  async releaseEscrow(clientId: string, jobId: string, workerId: string, amount: number) {
    const job = await this.jobs.findOne({ where: { id: jobId } });
    if (!job || job.clientId !== clientId) throw new NotFoundException('Job not found');

    const commissionRate = this.config.get<number>('COMMISSION_RATE', 0.05);
    const commission = amount * commissionRate;
    const workerAmount = amount - commission;

    const workerWallet = await this.ensureWallet(workerId);
    workerWallet.balance += workerAmount;
    workerWallet.availableBalance += workerAmount;
    await this.wallets.save(workerWallet);

    const platformWallet = await this.ensureWallet(clientId);
    // record transactions
    await this.transactions.save([
      this.transactions.create({
        reference: `ESCROW-RELEASE-${Date.now()}`,
        userId: workerId,
        jobId,
        type: TransactionType.ESCROW_RELEASE,
        status: TransactionStatus.SUCCESS,
        amount: workerAmount,
        metadata: { commission },
      }),
      this.transactions.create({
        reference: `COMMISSION-${Date.now()}`,
        userId: clientId,
        jobId,
        type: TransactionType.COMMISSION,
        status: TransactionStatus.SUCCESS,
        amount: commission,
      }),
    ]);

    await this.notifications.create(workerId, {
      type: 'PAYMENT',
      title: 'Payment released',
      body: `NGN ${workerAmount.toLocaleString()} has been credited to your wallet`,
    });

    return { workerAmount, commission };
  }

  async refund(clientId: string, jobId: string, amount: number) {
    const transaction = await this.transactions.save(
      this.transactions.create({
        reference: `REFUND-${Date.now()}`,
        userId: clientId,
        jobId,
        type: TransactionType.REFUND,
        status: TransactionStatus.SUCCESS,
        amount,
      }),
    );
    const wallet = await this.ensureWallet(clientId);
    wallet.balance += amount;
    wallet.availableBalance += amount;
    await this.wallets.save(wallet);
    return transaction;
  }

  async subscribe(userId: string, dto: CreateSubscriptionDto) {
    const planConfig: Record<string, { amount: number }> = {
      PROFESSIONAL: { amount: 5000 },
      BUSINESS: { amount: 15000 },
    };
    const amount = planConfig[dto.plan]?.amount ?? 0;
    const reference = `SUB-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user?.email) throw new BadRequestException('User email is required');

    const init = await this.paystack.initialize({
      email: user.email,
      amountKobo: Math.round(amount * 100),
      reference,
      callbackUrl: this.config.get<string>('PAYSTACK_CALLBACK_URL'),
      metadata: { userId, purpose: 'subscription', plan: dto.plan },
    });

    await this.subscriptions.save(
      this.subscriptions.create({
        userId,
        plan: dto.plan,
        status: SubscriptionStatus.PENDING,
        amount,
        providerRef: reference,
      }),
    );

    await this.transactions.save(
      this.transactions.create({
        reference,
        userId,
        type: TransactionType.SUBSCRIPTION,
        status: TransactionStatus.PENDING,
        amount,
      }),
    );

    return { reference, authorizationUrl: init.authorization_url, accessCode: init.access_code };
  }

  async verifySubscription(reference: string, userId: string) {
    const transaction = await this.transactions.findOne({ where: { reference, userId } });
    if (!transaction) throw new NotFoundException('Transaction not found');
    const data = await this.paystack.verify(reference);
    if (data.status !== 'success') {
      transaction.status = TransactionStatus.FAILED;
      await this.transactions.save(transaction);
      throw new BadRequestException('Payment not successful');
    }
    transaction.status = TransactionStatus.SUCCESS;
    await this.transactions.save(transaction);

    const subscription = await this.subscriptions.findOne({ where: { providerRef: reference } });
    if (subscription) {
      subscription.status = SubscriptionStatus.ACTIVE;
      subscription.startsAt = new Date();
      subscription.endsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await this.subscriptions.save(subscription);
    }

    return { message: 'Subscription activated', subscription };
  }

  async mySubscription(userId: string) {
    return this.subscriptions.findOne({
      where: { userId },
      order: { createdAt: 'DESC' },
    });
  }

  async featuredListing(userId: string, dto: FeaturedListingDto) {
    const job = await this.jobs.findOne({ where: { id: dto.jobId } });
    if (!job || job.clientId !== userId) throw new NotFoundException('Job not found');

    const priceMap: Record<string, number> = { FEATURED: 3000, URGENT: 2000, SPONSORED: 5000 };
    const amount = priceMap[dto.visibility] ?? 3000;
    const reference = `FEATURED-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user?.email) throw new BadRequestException('User email is required');

    const init = await this.paystack.initialize({
      email: user.email,
      amountKobo: Math.round(amount * 100),
      reference,
      callbackUrl: this.config.get<string>('PAYSTACK_CALLBACK_URL'),
      metadata: { userId, jobId: dto.jobId, purpose: 'featured_listing', visibility: dto.visibility },
    });

    await this.transactions.save(
      this.transactions.create({
        reference,
        userId,
        jobId: dto.jobId,
        type: TransactionType.FEATURED_LISTING,
        status: TransactionStatus.PENDING,
        amount,
        metadata: { visibility: dto.visibility, durationDays: dto.durationDays ?? 7 },
      }),
    );

    return { reference, authorizationUrl: init.authorization_url, accessCode: init.access_code };
  }

  async verifyFeaturedListing(reference: string, userId: string) {
    const transaction = await this.transactions.findOne({ where: { reference, userId } });
    if (!transaction) throw new NotFoundException('Transaction not found');
    const data = await this.paystack.verify(reference);
    if (data.status !== 'success') {
      transaction.status = TransactionStatus.FAILED;
      await this.transactions.save(transaction);
      throw new BadRequestException('Payment not successful');
    }
    transaction.status = TransactionStatus.SUCCESS;
    await this.transactions.save(transaction);

    const jobId = transaction.jobId;
    const visibility = (transaction.metadata as any)?.visibility || 'FEATURED';
    const durationDays = (transaction.metadata as any)?.durationDays || 7;
    if (jobId) {
      const job = await this.jobs.findOne({ where: { id: jobId } });
      if (job) {
        job.visibility = visibility as any;
        job.isFeatured = visibility === 'FEATURED';
        job.isUrgent = visibility === 'URGENT';
        job.isSponsored = visibility === 'SPONSORED';
        job.promotionExpiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);
        await this.jobs.save(job);
      }
    }

    return { message: 'Featured listing activated' };
  }

  async transactions(userId: string, query: { page?: number; limit?: number }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const total = await this.transactions.count({ where: { userId } });
    const items = await this.transactions.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async handleWebhook(rawBody: Buffer | undefined, signature?: string, payload?: any) {
    const valid = this.paystack.verifySignature(rawBody, signature);
    if (!valid) throw new BadRequestException('Invalid signature');

    if (payload?.event === 'charge.success') {
      const reference = payload.data?.reference;
      const transaction = await this.transactions.findOne({ where: { reference } });
      if (transaction && transaction.status === TransactionStatus.PENDING) {
        transaction.status = TransactionStatus.SUCCESS;
        await this.transactions.save(transaction);

        if (transaction.type === TransactionType.DEPOSIT) {
          const wallet = await this.ensureWallet(transaction.userId);
          wallet.balance += transaction.amount;
          wallet.availableBalance += transaction.amount;
          await this.wallets.save(wallet);
        }
      }
    }

    if (payload?.event === 'transfer.success' || payload?.event === 'transfer.failed') {
      const reference = payload.data?.reference;
      const transaction = await this.transactions.findOne({ where: { reference } });
      if (transaction) {
        transaction.status =
          payload.event === 'transfer.success'
            ? TransactionStatus.SUCCESS
            : TransactionStatus.FAILED;
        await this.transactions.save(transaction);
        if (transaction.status === TransactionStatus.FAILED) {
          const wallet = await this.ensureWallet(transaction.userId);
          wallet.availableBalance += transaction.amount;
          wallet.balance += transaction.amount;
          await this.wallets.save(wallet);
        }
      }
    }

    return { message: 'Webhook processed' };
  }
}
```

Need JobVisibility import from entities. Good. `as any` for visibility okay.

Now trust service/module. Rewrite. Uses reports, disputes, audit logs, user status. Let's update module.<|end|><|start|>start<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="command">
cd backend && cat > src/trust/trust.module.ts <<'EOF'
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog, Dispute, Job, Report, User } from '../entities';
import { TrustController } from './trust.controller';
import { TrustService } from './trust.service';

@Module({
  imports: [TypeOrmModule.forFeature([Report, Dispute, AuditLog, User, Job])],
  controllers: [TrustController],
  providers: [TrustService],
  exports: [TrustService],
})
export class TrustModule {}
EOF
echo done