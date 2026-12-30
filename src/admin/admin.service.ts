import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, MoreThan, Not, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import {
  AccountType,
  Application,
  ApplicationStatus,
  AuditLog,
  Dispute,
  DisputeStatus,
  Job,
  JobStatus,
  JobVisibility,
  Message,
  MessageThread,
  NotificationType,
  Report,
  ReportStatus,
  Review,
  SavedSearch,
  Subscription,
  SubscriptionPlan,
  SubscriptionStatus,
  Transaction,
  TransactionStatus,
  TransactionType,
  User,
  UserStatus,
  VerificationBadge,
  VerificationStatus,
  Wallet,
} from '../entities';
import { SettingsService } from '../settings/settings.service';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ProfileRemindersService } from '../users/profile-reminders.service';

type Page = { page?: number; limit?: number };
const REVENUE_TYPES = [TransactionType.COMMISSION, TransactionType.SUBSCRIPTION, TransactionType.FEATURED_LISTING];
const DAY = 24 * 60 * 60 * 1000;

function paging(q: Page, max = 100) {
  const page = Math.max(1, Number(q.page) || 1);
  const limit = Math.min(max, Math.max(1, Number(q.limit) || 20));
  return { page, limit, skip: (page - 1) * limit };
}

function result<T>(items: T[], total: number, page: number, limit: number) {
  return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
}

/** Days (or months) as zero-filled buckets keyed YYYY-MM-DD (or YYYY-MM). */
function buckets(count: number, unit: 'day' | 'month') {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => {
    const d =
      unit === 'day'
        ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - (count - 1 - i))
        : new Date(now.getFullYear(), now.getMonth() - (count - 1 - i), 1);
    const key = unit === 'day' ? d.toISOString().slice(0, 10) : d.toISOString().slice(0, 7);
    const label = unit === 'day' ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
    return { key, label, start: d };
  });
}

@Injectable()
export class AdminService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(Application) private readonly applications: Repository<Application>,
    @InjectRepository(Transaction) private readonly transactions: Repository<Transaction>,
    @InjectRepository(Subscription) private readonly subscriptions: Repository<Subscription>,
    @InjectRepository(Report) private readonly reports: Repository<Report>,
    @InjectRepository(Dispute) private readonly disputes: Repository<Dispute>,
    @InjectRepository(AuditLog) private readonly auditLogs: Repository<AuditLog>,
    @InjectRepository(SavedSearch) private readonly savedSearches: Repository<SavedSearch>,
    @InjectRepository(MessageThread) private readonly threads: Repository<MessageThread>,
    @InjectRepository(Message) private readonly messages: Repository<Message>,
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    @InjectRepository(VerificationBadge) private readonly badges: Repository<VerificationBadge>,
    @InjectRepository(Wallet) private readonly wallets: Repository<Wallet>,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly jobsService: JobsService,
    private readonly profileReminders: ProfileRemindersService,
  ) {}

  private audit(actorId: string | undefined, action: string, entity: string, entityId?: string, metadata?: unknown) {
    return this.auditLogs.save(this.auditLogs.create({ actorId, action, entity, entityId, metadata }));
  }

  private async sumWhere(where: any) {
    const row = await this.transactions
      .createQueryBuilder('t')
      .select('COALESCE(SUM(t.amount), 0)', 'total')
      .where(where.sql, where.params)
      .getRawOne();
    return Number(row?.total ?? 0);
  }

  // ---------------------------------------------------------------- overview

  /** Small, fast counts of work waiting for an admin (sidebar badges). */
  async navCounts() {
    const [pendingJobs, reportedJobs, pendingVerifications, openReports, openDisputes, pendingWithdrawals] = await Promise.all([
      this.jobs.count({ where: { status: JobStatus.PENDING_REVIEW } }),
      this.jobs.count({ where: { status: JobStatus.REPORTED } }),
      this.badges.count({ where: { status: VerificationStatus.PENDING } }),
      this.reports.count({ where: { status: ReportStatus.OPEN } }),
      this.disputes.count({ where: { status: In([DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW]) } }),
      this.transactions.count({ where: { type: TransactionType.WITHDRAWAL, status: TransactionStatus.PENDING } }),
    ]);
    return { pendingJobs, reportedJobs, pendingVerifications, openReports, openDisputes, pendingWithdrawals };
  }

  async overview() {
    const since30 = new Date(Date.now() - 30 * DAY);
    const [
      totalUsers,
      totalWorkers,
      totalClients,
      dualRole,
      newUsers30,
      suspendedUsers,
      totalJobs,
      openJobs,
      inProgressJobs,
      completedJobs,
      pendingJobs,
      totalApplications,
      openReports,
      openDisputes,
      activeSubscriptions,
      pendingVerifications,
    ] = await Promise.all([
      this.users.count(),
      this.users.count({ where: { accountType: AccountType.WORKER } }),
      this.users.count({ where: { accountType: AccountType.CLIENT } }),
      this.users.count({ where: { accountType: AccountType.BOTH } }),
      this.users.count({ where: { createdAt: MoreThan(since30) } }),
      this.users.count({ where: { status: UserStatus.SUSPENDED } }),
      this.jobs.count(),
      this.jobs.count({ where: { status: JobStatus.OPEN } }),
      this.jobs.count({ where: { status: JobStatus.IN_PROGRESS } }),
      this.jobs.count({ where: { status: JobStatus.COMPLETED } }),
      this.jobs.count({ where: { status: JobStatus.PENDING_REVIEW } }),
      this.applications.count(),
      this.reports.count({ where: { status: ReportStatus.OPEN } }),
      this.disputes.count({ where: { status: In([DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW]) } }),
      this.subscriptions.count({ where: { status: SubscriptionStatus.ACTIVE, endsAt: MoreThan(new Date()) } }),
      this.badges.count({ where: { status: VerificationStatus.PENDING } }),
    ]);

    const revenue = await this.sumWhere({ sql: 't.status = :s AND t.type IN (:...types)', params: { s: TransactionStatus.SUCCESS, types: REVENUE_TYPES } });
    const gmv = await this.sumWhere({ sql: 't.status = :s AND t.type = :type', params: { s: TransactionStatus.SUCCESS, type: TransactionType.ESCROW_DEPOSIT } });
    const revenue30 = await this.sumWhere({
      sql: 't.status = :s AND t.type IN (:...types) AND t.createdAt > :since',
      params: { s: TransactionStatus.SUCCESS, types: REVENUE_TYPES, since: since30 },
    });

    // 14-day activity: sign-ups, jobs posted and escrow volume per day.
    const days = buckets(14, 'day');
    const from = days[0].start;
    const [signups, posted, volume] = await Promise.all([
      this.users.find({ where: { createdAt: MoreThan(from) }, select: { createdAt: true } }),
      this.jobs.find({ where: { createdAt: MoreThan(from) }, select: { createdAt: true } }),
      this.transactions.find({
        where: { createdAt: MoreThan(from), status: TransactionStatus.SUCCESS, type: TransactionType.ESCROW_DEPOSIT },
        select: { createdAt: true, amount: true },
      }),
    ]);
    const dayKey = (d: Date) => {
      const x = new Date(d);
      return new Date(x.getFullYear(), x.getMonth(), x.getDate()).toISOString().slice(0, 10);
    };
    const series = days.map((b) => ({
      date: b.key,
      label: b.label,
      signups: signups.filter((u) => dayKey(u.createdAt) === b.key).length,
      jobs: posted.filter((j) => dayKey(j.createdAt) === b.key).length,
      volume: volume.filter((t) => dayKey(t.createdAt) === b.key).reduce((n, t) => n + Number(t.amount), 0),
    }));

    const [recentUsers, recentTransactions] = await Promise.all([
      this.users.find({ order: { createdAt: 'DESC' }, take: 6, relations: { state: true } }),
      this.transactions.find({ order: { createdAt: 'DESC' }, take: 8, relations: { user: true, job: true } }),
    ]);

    return {
      totals: {
        totalUsers,
        totalWorkers,
        totalClients,
        dualRole,
        newUsers30,
        suspendedUsers,
        totalJobs,
        openJobs,
        inProgressJobs,
        completedJobs,
        pendingJobs,
        totalApplications,
        openReports,
        openDisputes,
        activeSubscriptions,
        pendingVerifications,
        revenue,
        revenue30,
        gmv,
      },
      series,
      recentUsers,
      recentTransactions,
    };
  }

  // ---------------------------------------------------------------- users

  async listUsers(q: Page & { accountType?: AccountType; status?: UserStatus; search?: string; verified?: string; sort?: string; role?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.users
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.state', 'state')
      .leftJoinAndSelect('user.lga', 'lga')
      .leftJoinAndSelect('user.workerProfile', 'workerProfile')
      .leftJoinAndSelect('user.clientProfile', 'clientProfile');
    if (q.accountType) qb.andWhere('user.accountType = :type', { type: q.accountType });
    if (q.role === 'workers') qb.andWhere('user.accountType IN (:...wt)', { wt: [AccountType.WORKER, AccountType.BOTH] });
    if (q.role === 'clients') qb.andWhere('user.accountType IN (:...ct)', { ct: [AccountType.CLIENT, AccountType.BOTH] });
    if (q.status) qb.andWhere('user.status = :status', { status: q.status });
    if (q.search) qb.andWhere('(user.fullName ILIKE :q OR user.email ILIKE :q OR user.phone ILIKE :q)', { q: `%${q.search}%` });
    if (q.verified === 'true') qb.andWhere("EXISTS (SELECT 1 FROM verification_badges b WHERE b.\"userId\" = user.id AND b.status = 'VERIFIED')");
    if (q.verified === 'pending') qb.andWhere("EXISTS (SELECT 1 FROM verification_badges b WHERE b.\"userId\" = user.id AND b.status = 'PENDING')");
    if (q.sort === 'trust') qb.orderBy('user.trustScore', 'DESC', 'NULLS LAST');
    else if (q.sort === 'trust_low') qb.orderBy('user.trustScore', 'ASC', 'NULLS FIRST');
    else qb.orderBy('user.createdAt', 'DESC');
    const [items, total] = await qb.skip(skip).take(limit).getManyAndCount();
    return result(items, total, page, limit);
  }

  async userDetail(id: string) {
    const user = await this.users.findOne({
      where: { id },
      relations: { workerProfile: { skills: { skill: true } }, clientProfile: true, badges: true, state: true, lga: true, ward: true, community: true },
    });
    if (!user) throw new NotFoundException('User not found');
    const [jobsPosted, applications, hired, reviewsReceived, disputes, wallet, subscription] = await Promise.all([
      this.jobs.count({ where: { clientId: id } }),
      this.applications.count({ where: { workerId: id } }),
      this.applications.count({ where: { workerId: id, status: ApplicationStatus.ACCEPTED } }),
      this.reviews.count({ where: { revieweeId: id } }),
      this.disputes.count({ where: [{ openedById: id }, { againstId: id }] }),
      this.wallets.findOne({ where: { userId: id } }),
      this.subscriptions.findOne({ where: { userId: id, status: SubscriptionStatus.ACTIVE }, order: { endsAt: 'DESC' } }),
    ]);
    return {
      user,
      stats: { jobsPosted, applications, hired, reviewsReceived, disputes },
      wallet: wallet ? { balance: wallet.balance, availableBalance: wallet.availableBalance, hasBank: !!wallet.recipientCode } : null,
      subscription,
    };
  }

  /** Credits a member's wallet for a manual bank transfer top-up. */
  async creditWallet(actorId: string, id: string, amount: number, note?: string) {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Enter a valid amount');
    let wallet = await this.wallets.findOne({ where: { userId: id } });
    if (!wallet) wallet = await this.wallets.save(this.wallets.create({ userId: id }));
    wallet.balance += amount;
    wallet.availableBalance += amount;
    await this.wallets.save(wallet);
    const reference = `MANUAL-${Date.now()}-${Math.floor(Math.random() * 1e6).toString().padStart(6, '0')}`;
    await this.transactions.save(
      this.transactions.create({
        reference,
        userId: id,
        type: TransactionType.DEPOSIT,
        status: TransactionStatus.SUCCESS,
        amount,
        provider: 'manual',
        metadata: { source: 'manual', note: note || undefined, creditedBy: actorId },
      }),
    );
    await Promise.all([
      this.audit(actorId, 'WALLET_CREDITED', 'User', id, { amount, note, reference }),
      this.notifications.create(id, {
        type: NotificationType.PAYMENT,
        title: 'Wallet funded',
        body: `₦${amount.toLocaleString()} was added to your wallet.`,
      }),
    ]);
    return { message: 'Wallet credited', wallet: { balance: wallet.balance, availableBalance: wallet.availableBalance }, reference };
  }

  /** Approves a pending manual deposit: credits the member's wallet and marks the transaction successful. */
  async approveManualDeposit(actorId: string, transactionId: string) {
    const transaction = await this.transactions.findOne({ where: { id: transactionId } });
    if (!transaction || transaction.type !== TransactionType.DEPOSIT || transaction.status !== TransactionStatus.PENDING || transaction.provider !== 'manual') {
      throw new BadRequestException('This is not a pending manual deposit');
    }
    let wallet = await this.wallets.findOne({ where: { userId: transaction.userId } });
    if (!wallet) wallet = await this.wallets.save(this.wallets.create({ userId: transaction.userId }));
    const amount = Number(transaction.amount);
    wallet.balance += amount;
    wallet.availableBalance += amount;
    await this.wallets.save(wallet);
    transaction.status = TransactionStatus.SUCCESS;
    transaction.metadata = { ...(transaction.metadata || {}), creditedBy: actorId, approvedAt: new Date().toISOString() };
    await this.transactions.save(transaction);
    await Promise.all([
      this.audit(actorId, 'DEPOSIT_APPROVED', 'Transaction', transaction.id, { amount, userId: transaction.userId }),
      this.notifications.create(transaction.userId, {
        type: NotificationType.PAYMENT,
        title: 'Wallet funded',
        body: `₦${amount.toLocaleString()} was added to your wallet.`,
      }),
    ]);
    return { message: 'Deposit approved', transaction };
  }

  async updateUserStatus(actorId: string, id: string, status: UserStatus, reason?: string) {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    if (user.id === actorId) throw new BadRequestException('You cannot change your own status');
    user.status = status;
    // One round trip each, in parallel: the hosted database is slow per query.
    await Promise.all([
      this.users.update(id, { status }),
      this.audit(actorId, 'USER_STATUS_UPDATED', 'User', id, { status, reason }),
      this.notifications.create(id, {
        type: NotificationType.SYSTEM,
        title: status === UserStatus.ACTIVE ? 'Account reactivated' : 'Account suspended',
        body: status === UserStatus.ACTIVE ? 'Your account is active again.' : `Your account has been suspended.${reason ? ` Reason: ${reason}` : ''}`,
      }),
    ]);
    return user;
  }

  async updateTrustScore(actorId: string, id: string, trustScore: number) {
    if (trustScore < 0 || trustScore > 100) throw new BadRequestException('Trust score must be between 0 and 100');
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    const previous = user.trustScore;
    user.trustScore = trustScore;
    await this.users.save(user);
    await this.audit(actorId, 'TRUST_SCORE_UPDATED', 'User', id, { from: previous, to: trustScore });
    return user;
  }

  async updateUser(actorId: string, id: string, dto: { fullName?: string; email?: string; phone?: string; accountType?: AccountType; status?: UserStatus; trustScore?: number }) {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    if (user.id === actorId && dto.accountType && dto.accountType !== AccountType.ADMIN) {
      throw new BadRequestException('You cannot remove your own admin role');
    }
    if (dto.fullName !== undefined) user.fullName = dto.fullName;
    if (dto.email !== undefined) user.email = dto.email.trim().toLowerCase();
    if (dto.phone !== undefined) user.phone = dto.phone;
    if (dto.accountType !== undefined) user.accountType = dto.accountType;
    if (dto.status !== undefined) user.status = dto.status;
    if (dto.trustScore !== undefined) {
      if (dto.trustScore < 0 || dto.trustScore > 100) throw new BadRequestException('Trust score must be between 0 and 100');
      user.trustScore = dto.trustScore;
    }
    await this.users.save(user);
    await this.audit(actorId, 'USER_UPDATED', 'User', id, dto);
    return user;
  }

  async deleteUser(actorId: string, id: string) {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    if (user.id === actorId) throw new BadRequestException('You cannot delete your own account');
    if (user.accountType === AccountType.ADMIN) {
      const admins = await this.users.count({ where: { accountType: AccountType.ADMIN } });
      if (admins <= 1) throw new BadRequestException('Cannot delete the last admin');
    }
    await this.users.delete(id);
    await this.audit(actorId, 'USER_DELETED', 'User', id, { email: user.email, fullName: user.fullName });
    return { message: 'User deleted' };
  }

  admins() {
    return this.users.find({ where: { accountType: AccountType.ADMIN }, order: { createdAt: 'ASC' } });
  }

  async createAdmin(actorId: string, dto: { email: string; fullName: string; password: string }) {
    const email = dto.email.trim().toLowerCase();
    if (await this.users.findOne({ where: { email } })) throw new ConflictException('An account with this email already exists');
    const user = await this.users.save(
      this.users.create({
        email,
        fullName: dto.fullName,
        passwordHash: await bcrypt.hash(dto.password, 12),
        accountType: AccountType.ADMIN,
        status: UserStatus.ACTIVE,
        emailVerified: true,
      }),
    );
    await this.audit(actorId, 'ADMIN_CREATED', 'User', user.id, { email });
    return user;
  }

  /** Users who have set or verified their location, most recent first. */
  async locationLogs(q: Page & { verified?: string; search?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.users
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.state', 'state')
      .leftJoinAndSelect('user.lga', 'lga')
      .leftJoinAndSelect('user.ward', 'ward')
      .leftJoinAndSelect('user.community', 'community')
      .where('user.lastLocationCheckAt IS NOT NULL');
    if (q.verified === 'true') qb.andWhere('user.locationVerified = true');
    if (q.verified === 'false') qb.andWhere('user.locationVerified = false');
    if (q.search) qb.andWhere('(user.fullName ILIKE :q OR community.name ILIKE :q OR lga.name ILIKE :q)', { q: `%${q.search}%` });
    const [items, total] = await qb.orderBy('user.lastLocationCheckAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    return result(items, total, page, limit);
  }

  // ---------------------------------------------------------------- jobs & applications

  async listJobs(q: Page & { status?: JobStatus; search?: string; promoted?: string; reported?: string; external?: string; requested?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.jobs
      .createQueryBuilder('job')
      .leftJoinAndSelect('job.client', 'client')
      .leftJoinAndSelect('job.category', 'category')
      .leftJoinAndSelect('job.state', 'state')
      .leftJoinAndSelect('job.lga', 'lga');
    if (q.status) qb.andWhere('job.status = :status', { status: q.status });
    if (q.search) qb.andWhere('(job.title ILIKE :q OR job.reference ILIKE :q OR client.fullName ILIKE :q)', { q: `%${q.search}%` });
    if (q.promoted === 'true') qb.andWhere('job.visibility != :std', { std: JobVisibility.STANDARD });
    if (q.external === 'true') qb.andWhere('job.externalSource IS NOT NULL');
    if (q.requested === 'true') qb.andWhere('job.requestedWorkerId IS NOT NULL');
    if (q.reported === 'true') {
      qb.andWhere(
        "(job.status = :reportedStatus OR EXISTS (SELECT 1 FROM reports r WHERE r.\"targetType\" = 'JOB' AND r.\"targetId\" = CAST(job.id AS varchar) AND r.status = 'OPEN'))",
        { reportedStatus: JobStatus.REPORTED },
      );
    }
    const [items, total] = await qb.orderBy('job.createdAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    return result(items, total, page, limit);
  }

  async updateJobStatus(actorId: string, id: string, status: JobStatus, reason?: string) {
    const job = await this.jobs.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    const from = job.status;
    job.status = status;
    if (status === JobStatus.OPEN && !job.publishedAt) job.publishedAt = new Date();
    if (status === JobStatus.COMPLETED && !job.completedAt) job.completedAt = new Date();
    await this.jobs.save(job);
    if (status === JobStatus.OPEN && from !== JobStatus.OPEN) this.jobsService.notifyMatches(id);
    await this.audit(actorId, 'JOB_STATUS_UPDATED', 'Job', id, { from, to: status, reason });
    if (from !== status) {
      await this.notifications.create(job.clientId, {
        type: NotificationType.SYSTEM,
        title: status === JobStatus.OPEN && from === JobStatus.PENDING_REVIEW ? 'Job approved' : 'Job status changed',
        body: `${job.title} is now ${status.toLowerCase().replace('_', ' ')}.${reason ? ` ${reason}` : ''}`,
        data: { jobId: id },
      });
    }
    return job;
  }

  /** Admin can promote or un-promote a job without payment. */
  async promoteJob(actorId: string, id: string, visibility: JobVisibility, days = 7) {
    const job = await this.jobs.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    job.visibility = visibility;
    job.isFeatured = visibility === JobVisibility.FEATURED;
    job.isUrgent = visibility === JobVisibility.URGENT;
    job.isSponsored = visibility === JobVisibility.SPONSORED;
    job.promotionExpiresAt = visibility === JobVisibility.STANDARD ? (null as unknown as Date) : new Date(Date.now() + days * DAY);
    await this.jobs.save(job);
    await this.audit(actorId, 'JOB_PROMOTION_SET', 'Job', id, { visibility, days });
    return job;
  }

  async listApplications(q: Page & { status?: ApplicationStatus; search?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.applications
      .createQueryBuilder('app')
      .leftJoinAndSelect('app.job', 'job')
      .leftJoinAndSelect('job.client', 'client')
      .leftJoinAndSelect('app.worker', 'worker');
    if (q.status) qb.andWhere('app.status = :status', { status: q.status });
    if (q.search) qb.andWhere('(job.title ILIKE :q OR worker.fullName ILIKE :q OR client.fullName ILIKE :q)', { q: `%${q.search}%` });
    const [items, total] = await qb.orderBy('app.createdAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    return result(items, total, page, limit);
  }

  // ---------------------------------------------------------------- money

  async listTransactions(q: Page & { status?: TransactionStatus; type?: TransactionType; search?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.transactions.createQueryBuilder('t').leftJoinAndSelect('t.user', 'user').leftJoinAndSelect('t.job', 'job');
    if (q.status) qb.andWhere('t.status = :status', { status: q.status });
    if (q.type) qb.andWhere('t.type = :type', { type: q.type });
    if (q.search) qb.andWhere('(t.reference ILIKE :q OR user.fullName ILIKE :q OR job.title ILIKE :q)', { q: `%${q.search}%` });
    const [items, total] = await qb.orderBy('t.createdAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    return result(items, total, page, limit);
  }

  async finance() {
    const byType = await this.transactions
      .createQueryBuilder('t')
      .select('t.type', 'type')
      .addSelect('t.status', 'status')
      .addSelect('COALESCE(SUM(t.amount), 0)', 'total')
      .addSelect('COUNT(t.id)', 'count')
      .groupBy('t.type')
      .addGroupBy('t.status')
      .getRawMany();
    const total = (type: TransactionType, status = TransactionStatus.SUCCESS) =>
      Number(byType.find((r) => r.type === type && r.status === status)?.total ?? 0);
    const count = (type: TransactionType, status = TransactionStatus.SUCCESS) =>
      Number(byType.find((r) => r.type === type && r.status === status)?.count ?? 0);

    const months = buckets(12, 'month');
    const rows = await this.transactions.find({
      where: { status: TransactionStatus.SUCCESS, type: In([...REVENUE_TYPES, TransactionType.ESCROW_DEPOSIT]), createdAt: MoreThan(months[0].start) },
      select: { type: true, amount: true, createdAt: true },
    });
    const series = months.map((m) => {
      const inMonth = rows.filter((r) => new Date(r.createdAt).toISOString().slice(0, 7) === m.key);
      const sum = (types: TransactionType[]) => inMonth.filter((r) => types.includes(r.type)).reduce((n, r) => n + Number(r.amount), 0);
      return {
        month: m.key,
        label: m.label,
        commission: sum([TransactionType.COMMISSION]),
        subscriptions: sum([TransactionType.SUBSCRIPTION]),
        promotions: sum([TransactionType.FEATURED_LISTING]),
        escrow: sum([TransactionType.ESCROW_DEPOSIT]),
      };
    });

    const escrowHeld =
      total(TransactionType.ESCROW_DEPOSIT) - total(TransactionType.ESCROW_RELEASE) - total(TransactionType.COMMISSION) - total(TransactionType.REFUND);
    const walletRow = await this.wallets.createQueryBuilder('w').select('COALESCE(SUM(w.balance), 0)', 'total').getRawOne();

    return {
      revenue: {
        total: REVENUE_TYPES.reduce((n, t) => n + total(t), 0),
        commission: total(TransactionType.COMMISSION),
        subscriptions: total(TransactionType.SUBSCRIPTION),
        promotions: total(TransactionType.FEATURED_LISTING),
      },
      flows: {
        deposits: total(TransactionType.DEPOSIT),
        depositCount: count(TransactionType.DEPOSIT),
        pendingDeposits: total(TransactionType.DEPOSIT, TransactionStatus.PENDING),
        withdrawals: total(TransactionType.WITHDRAWAL),
        withdrawalCount: count(TransactionType.WITHDRAWAL),
        pendingWithdrawals: total(TransactionType.WITHDRAWAL, TransactionStatus.PENDING),
        failedWithdrawals: count(TransactionType.WITHDRAWAL, TransactionStatus.FAILED),
        escrowDeposited: total(TransactionType.ESCROW_DEPOSIT),
        escrowReleased: total(TransactionType.ESCROW_RELEASE),
        refunds: total(TransactionType.REFUND),
        escrowHeld,
        walletBalances: Number(walletRow?.total ?? 0),
      },
      rates: {
        commissionRate: await this.settings.get('fees.commissionRate'),
        reducedCommissionRate: await this.settings.get('fees.reducedCommissionRate'),
      },
      series,
    };
  }

  async listSubscriptions(q: Page & { plan?: SubscriptionPlan; status?: SubscriptionStatus; search?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.subscriptions.createQueryBuilder('s').leftJoinAndSelect('s.user', 'user');
    if (q.plan) qb.andWhere('s.plan = :plan', { plan: q.plan });
    if (q.status) qb.andWhere('s.status = :status', { status: q.status });
    if (q.search) qb.andWhere('user.fullName ILIKE :q', { q: `%${q.search}%` });
    const [items, total] = await qb.orderBy('s.createdAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    const activeByPlan = await this.subscriptions
      .createQueryBuilder('s')
      .select('s.plan', 'plan')
      .addSelect('COUNT(s.id)', 'count')
      .addSelect('COALESCE(SUM(s.amount), 0)', 'mrr')
      .where('s.status = :active AND s.endsAt > NOW()', { active: SubscriptionStatus.ACTIVE })
      .groupBy('s.plan')
      .getRawMany();
    return { ...result(items, total, page, limit), activeByPlan: activeByPlan.map((r) => ({ plan: r.plan, count: Number(r.count), mrr: Number(r.mrr) })) };
  }

  /** Free-plan users: everyone with no active paid subscription. */
  async freePlanUsers(q: Page & { search?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.users
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.state', 'state')
      .where('user.accountType != :admin', { admin: AccountType.ADMIN })
      .andWhere("NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.\"userId\" = user.id AND s.status = 'ACTIVE' AND s.\"endsAt\" > NOW())");
    if (q.search) qb.andWhere('(user.fullName ILIKE :q OR user.email ILIKE :q)', { q: `%${q.search}%` });
    const [items, total] = await qb.orderBy('user.createdAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    return result(items, total, page, limit);
  }

  // ---------------------------------------------------------------- trust

  async listReports(q: Page & { status?: ReportStatus; targetType?: string; search?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.reports.createQueryBuilder('r').leftJoinAndSelect('r.reporter', 'reporter');
    if (q.status) qb.andWhere('r.status = :status', { status: q.status });
    if (q.targetType) qb.andWhere('r.targetType = :tt', { tt: q.targetType });
    if (q.search) qb.andWhere('(r.reason ILIKE :q OR r.details ILIKE :q OR reporter.fullName ILIKE :q)', { q: `%${q.search}%` });
    const [items, total] = await qb.orderBy('r.createdAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    return result(items, total, page, limit);
  }

  async updateReport(actorId: string, id: string, status: ReportStatus, note?: string) {
    const report = await this.reports.findOne({ where: { id } });
    if (!report) throw new NotFoundException('Report not found');
    report.status = status;
    await this.reports.save(report);
    await this.audit(actorId, 'REPORT_UPDATED', 'Report', id, { status, note });
    return report;
  }

  async listDisputes(q: Page & { status?: DisputeStatus; search?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.disputes
      .createQueryBuilder('d')
      .leftJoinAndSelect('d.openedBy', 'openedBy')
      .leftJoinAndSelect('d.against', 'against')
      .leftJoinAndSelect('d.job', 'job');
    if (q.status) qb.andWhere('d.status = :status', { status: q.status });
    if (q.search) qb.andWhere('(d.reference ILIKE :q OR d.reason ILIKE :q OR openedBy.fullName ILIKE :q OR against.fullName ILIKE :q)', { q: `%${q.search}%` });
    const [items, total] = await qb.orderBy('d.createdAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    return result(items, total, page, limit);
  }

  async resolveDispute(actorId: string, id: string, status: DisputeStatus, resolution?: string) {
    const dispute = await this.disputes.findOne({ where: { id } });
    if (!dispute) throw new NotFoundException('Dispute not found');
    dispute.status = status;
    if (resolution !== undefined) dispute.resolution = resolution;
    if (status === DisputeStatus.RESOLVED || status === DisputeStatus.CLOSED) dispute.resolvedAt = new Date();
    await this.disputes.save(dispute);
    await this.audit(actorId, 'DISPUTE_UPDATED', 'Dispute', id, { status, resolution });
    for (const userId of [dispute.openedById, dispute.againstId]) {
      await this.notifications.create(userId, {
        type: NotificationType.SYSTEM,
        title: `Dispute ${dispute.reference} ${status.toLowerCase().replace('_', ' ')}`,
        body: resolution || 'An admin has updated this dispute.',
        data: { disputeId: id, jobId: dispute.jobId },
      });
    }
    return dispute;
  }

  // ---------------------------------------------------------------- misc lists

  async listSavedSearches(q: Page & { search?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.savedSearches.createQueryBuilder('s').leftJoinAndSelect('s.user', 'user');
    if (q.search) qb.andWhere('(s.name ILIKE :q OR s.query ILIKE :q OR user.fullName ILIKE :q)', { q: `%${q.search}%` });
    const [items, total] = await qb.orderBy('s.createdAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    return result(items, total, page, limit);
  }

  async deleteSavedSearch(actorId: string, id: string) {
    const found = await this.savedSearches.findOne({ where: { id } });
    if (!found) throw new NotFoundException('Saved search not found');
    await this.savedSearches.delete(id);
    await this.audit(actorId, 'SAVED_SEARCH_DELETED', 'SavedSearch', id);
    return { message: 'Saved search deleted' };
  }

  async deleteThread(actorId: string, id: string) {
    const thread = await this.threads.findOne({ where: { id } });
    if (!thread) throw new NotFoundException('Thread not found');
    await this.messages.delete({ threadId: id });
    await this.threads.delete(id);
    await this.audit(actorId, 'THREAD_DELETED', 'MessageThread', id);
    return { message: 'Conversation deleted' };
  }

  /** Conversation metadata only (who, which job, how many messages); never message content. */
  async listThreads(q: Page & { search?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.threads
      .createQueryBuilder('t')
      .leftJoinAndSelect('t.client', 'client')
      .leftJoinAndSelect('t.worker', 'worker')
      .leftJoinAndSelect('t.job', 'job');
    if (q.search) qb.andWhere('(client.fullName ILIKE :q OR worker.fullName ILIKE :q OR job.title ILIKE :q)', { q: `%${q.search}%` });
    const [threads, total] = await qb.orderBy('t.lastMessageAt', 'DESC', 'NULLS LAST').skip(skip).take(limit).getManyAndCount();
    const counts = threads.length
      ? await this.messages
          .createQueryBuilder('m')
          .select('m.threadId', 'threadId')
          .addSelect('COUNT(m.id)', 'count')
          .where('m.threadId IN (:...ids)', { ids: threads.map((t) => t.id) })
          .groupBy('m.threadId')
          .getRawMany()
      : [];
    const items = threads.map((t) => ({ ...t, messageCount: Number(counts.find((c) => c.threadId === t.id)?.count ?? 0) }));
    const totalMessages = await this.messages.count();
    const last24h = await this.messages.count({ where: { createdAt: MoreThan(new Date(Date.now() - DAY)) } });
    return { ...result(items, total, page, limit), totals: { threads: total, messages: totalMessages, last24h } };
  }

  async listAuditLogs(q: Page & { entity?: string; action?: string; search?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.auditLogs.createQueryBuilder('a').leftJoinAndSelect('a.actor', 'actor');
    if (q.entity) qb.andWhere('a.entity = :entity', { entity: q.entity });
    if (q.action) qb.andWhere('a.action = :action', { action: q.action });
    if (q.search) qb.andWhere('(a.action ILIKE :q OR a.entity ILIKE :q OR actor.fullName ILIKE :q OR a.entityId ILIKE :q)', { q: `%${q.search}%` });
    const [items, total] = await qb.orderBy('a.createdAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    return result(items, total, page, limit);
  }

  // ---------------------------------------------------------------- settings & announcements

  settingsAll() {
    return this.settings.all();
  }

  async setSetting(actorId: string, key: string, value: unknown) {
    const all = await this.settings.set(key, value);
    await this.audit(actorId, 'SETTING_UPDATED', 'Setting', key, { value });
    return all;
  }

  async resetSetting(actorId: string, key: string) {
    const all = await this.settings.reset(key);
    await this.audit(actorId, 'SETTING_RESET', 'Setting', key);
    return all;
  }

  async announce(actorId: string, dto: { title: string; body: string; audience: 'ALL' | 'WORKERS' | 'CLIENTS' | 'APPRENTICES' | 'ADMINS'; channel?: string }) {
    if (!dto.title?.trim() || !dto.body?.trim()) throw new BadRequestException('Add a title and a message');
    const result = await this.notifications.broadcast(dto.audience, { title: dto.title.trim(), body: dto.body.trim(), type: NotificationType.SYSTEM, data: { announcement: true } });
    await this.audit(actorId, 'ANNOUNCEMENT_SENT', 'Announcement', undefined, { ...dto, ...result });
    return result;
  }

  async announcements(q: Page) {
    return this.listAuditLogs({ ...q, action: 'ANNOUNCEMENT_SENT' });
  }

  /** Workers' current verification badges, for the admin verification queue. */
  async verificationQueue(q: Page & { status?: VerificationStatus; type?: string }) {
    const { page, limit, skip } = paging(q);
    const qb = this.badges.createQueryBuilder('b').leftJoinAndSelect('b.user', 'user');
    qb.where('b.status = :status', { status: q.status ?? VerificationStatus.PENDING });
    if (q.type) qb.andWhere('b.type = :type', { type: q.type });
    const [items, total] = await qb.orderBy('b.createdAt', 'ASC').skip(skip).take(limit).getManyAndCount();
    return result(items, total, page, limit);
  }

  /** Users without any profile picture or verified badge yet (for nudges). */
  incompleteProfiles() {
    return this.users.count({ where: { avatarUrl: IsNull(), accountType: Not(AccountType.ADMIN) } });
  }

  /** Emails every user whose account is still incomplete to finish updating it. */
  async sendProfileReminders(actorId: string) {
    const outcome = await this.profileReminders.sendReminders({ force: true });
    await this.audit(actorId, 'PROFILE_REMINDERS_SENT', 'User', 'bulk', outcome);
    return outcome;
  }
}
