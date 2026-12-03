import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  Category,
  Dispute,
  ExternalFeed,
  Job,
  JobStatus,
  PlatformSetting,
  Report,
  Skill,
  Subscription,
  Transaction,
  User,
  UserStatus,
} from '../entities';
import { AdminQueryDto, UpdatePlatformSettingDto } from './dto/admin.dto';

@Injectable()
export class AdminService {
  constructor(
    @InjectRepository(User) private readonly usersRepo: Repository<User>,
    @InjectRepository(Job) private readonly jobsRepo: Repository<Job>,
    @InjectRepository(Category) private readonly categoriesRepo: Repository<Category>,
    @InjectRepository(Skill) private readonly skillsRepo: Repository<Skill>,
    @InjectRepository(Transaction) private readonly transactionsRepo: Repository<Transaction>,
    @InjectRepository(Subscription) private readonly subscriptionsRepo: Repository<Subscription>,
    @InjectRepository(Report) private readonly reportsRepo: Repository<Report>,
    @InjectRepository(Dispute) private readonly disputesRepo: Repository<Dispute>,
    @InjectRepository(ExternalFeed) private readonly feedsRepo: Repository<ExternalFeed>,
    @InjectRepository(PlatformSetting) private readonly settingsRepo: Repository<PlatformSetting>,
  ) {}

  async overview() {
    return this.dashboard();
  }

  async dashboard() {
    const [
      totalUsers,
      totalWorkers,
      totalClients,
      totalJobs,
      openJobs,
      completedJobs,
      totalTransactions,
      pendingReports,
      openDisputes,
      activeSubscriptions,
    ] = await Promise.all([
      this.usersRepo.count(),
      this.usersRepo.count({ where: { accountType: 'WORKER' as any } }),
      this.usersRepo.count({ where: { accountType: 'CLIENT' as any } }),
      this.jobsRepo.count(),
      this.jobsRepo.count({ where: { status: 'OPEN' as any } }),
      this.jobsRepo.count({ where: { status: 'COMPLETED' as any } }),
      this.transactionsRepo.count(),
      this.reportsRepo.count({ where: { status: 'OPEN' as any } }),
      this.disputesRepo.count({ where: { status: 'OPEN' as any } }),
      this.subscriptionsRepo.count({ where: { status: 'ACTIVE' as any } }),
    ]);

    const revenue = await this.transactionsRepo
      .createQueryBuilder('t')
      .select('COALESCE(SUM(t.amount), 0)', 'total')
      .where('t.status = :status', { status: 'SUCCESS' })
      .andWhere('t.type IN (:...types)', { types: ['COMMISSION', 'SUBSCRIPTION', 'FEATURED_LISTING'] })
      .getRawOne();

    return {
      totalUsers,
      totalWorkers,
      totalClients,
      totalJobs,
      openJobs,
      completedJobs,
      totalTransactions,
      pendingReports,
      openDisputes,
      activeSubscriptions,
      revenue: Number(revenue?.total ?? 0),
    };
  }

  async users(query: any) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: any = {};
    if (query.status) where.status = query.status;
    const total = await this.usersRepo.count({ where });
    const items = await this.usersRepo.find({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async jobs(query: AdminQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: any = {};
    if (query.status) where.status = query.status;
    const total = await this.jobsRepo.count({ where });
    const items = await this.jobsRepo.find({
      where,
      relations: ['client', 'category', 'state', 'lga'] as any,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async transactions(query: AdminQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: any = {};
    if (query.status) where.status = query.status;
    const total = await this.transactionsRepo.count({ where });
    const items = await this.transactionsRepo.find({
      where,
      relations: ['user', 'job'] as any,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async categories() {
    return this.categoriesRepo.find({ order: { name: 'ASC' }, relations: ['children'] as any });
  }

  async skills() {
    return this.skillsRepo.find({ order: { name: 'ASC' }, relations: ['category'] as any });
  }

  async reports(query: AdminQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: any = {};
    if (query.status) where.status = query.status;
    const total = await this.reportsRepo.count({ where });
    const items = await this.reportsRepo.find({
      where,
      relations: ['reporter'] as any,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async disputes(query: AdminQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: any = {};
    if (query.status) where.status = query.status;
    const total = await this.disputesRepo.count({ where });
    const items = await this.disputesRepo.find({
      where,
      relations: ['openedBy', 'against', 'job'] as any,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async updateUserStatus(id: string, dto: { status: UserStatus }) {
    const user = await this.usersRepo.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    user.status = dto.status;
    return this.usersRepo.save(user);
  }

  async updateJob(id: string, dto: { status: JobStatus }) {
    const job = await this.jobsRepo.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    job.status = dto.status;
    return this.jobsRepo.save(job);
  }

  async subscriptions() {
    return this.subscriptionsRepo.find({ relations: ['user'] as any, order: { createdAt: 'DESC' } as any } as any);
  }

  async auditLogs(query: { page?: number; limit?: number }) {
    return this.usersRepo.find({ order: { updatedAt: 'DESC' }, take: query.limit ?? 20, skip: ((query.page ?? 1) - 1) * (query.limit ?? 20) });
  }

  async feeds() {
    return this.feedsRepo.find({ order: { createdAt: 'DESC' } });
  }

  async createFeed(data: any) {
    return this.feedsRepo.save(this.feedsRepo.create(data));
  }

  async updateFeed(id: string, data: any) {
    const feed = await this.feedsRepo.findOne({ where: { id } });
    if (!feed) throw new NotFoundException('Feed not found');
    Object.assign(feed, data);
    await this.feedsRepo.save(feed);
    return feed;
  }

  async removeFeed(id: string) {
    await this.feedsRepo.delete(id);
    return { message: 'Feed deleted' };
  }

  async settings() {
    return this.settingsRepo.find();
  }

  async updateSetting(key: string, dto: UpdatePlatformSettingDto) {
    let setting = await this.settingsRepo.findOne({ where: { key } });
    if (!setting) {
      setting = this.settingsRepo.create({ key, value: dto.value });
    } else {
      setting.value = dto.value;
    }
    await this.settingsRepo.save(setting);
    return setting;
  }
}
