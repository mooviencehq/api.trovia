import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog, Dispute, DisputeStatus, Job, Report, ReportStatus, User, UserStatus } from '../entities';
import {
  CreateDisputeDto,
  CreateReportDto,
  ResolveDisputeDto,
  UpdateUserStatusDto,
} from './dto/trust.dto';

@Injectable()
export class TrustService {
  constructor(
    @InjectRepository(Report) private readonly reports: Repository<Report>,
    @InjectRepository(Dispute) private readonly disputes: Repository<Dispute>,
    @InjectRepository(AuditLog) private readonly auditLogs: Repository<AuditLog>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
  ) {}

  async report(reporterId: string, dto: CreateReportDto) {
    return this.reports.save(
      this.reports.create({
        reporterId,
        targetType: dto.targetType,
        targetId: dto.targetId,
        reason: dto.reason,
        details: dto.details,
      }),
    );
  }

  async listReports(query: { page?: number; limit?: number; status?: ReportStatus }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: any = {};
    if (query.status) where.status = query.status;
    const total = await this.reports.count({ where });
    const items = await this.reports.find({
      where,
      relations: ['reporter'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async updateReportStatus(id: string, status: ReportStatus) {
    const report = await this.reports.findOne({ where: { id } });
    if (!report) throw new NotFoundException('Report not found');
    report.status = status;
    await this.reports.save(report);
    return report;
  }

  async createDispute(userId: string, dto: CreateDisputeDto) {
    const job = await this.jobs.findOne({ where: { id: dto.jobId } });
    if (!job) throw new NotFoundException('Job not found');
    const againstId = job.clientId === userId ? (dto.againstId || job.clientId) : job.clientId;
    const dispute = await this.disputes.save(
      this.disputes.create({
        reference: `DISP-${Date.now()}`,
        jobId: dto.jobId,
        openedById: userId,
        againstId,
        reason: dto.reason,
        description: dto.description,
        status: DisputeStatus.OPEN,
      }),
    );
    return this.disputes.findOne({ where: { id: dispute.id }, relations: ['openedBy', 'against', 'job'] });
  }

  async listDisputes(query: { page?: number; limit?: number; status?: DisputeStatus }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: any = {};
    if (query.status) where.status = query.status;
    const total = await this.disputes.count({ where });
    const items = await this.disputes.find({
      where,
      relations: ['openedBy', 'against', 'job'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async getDispute(id: string) {
    const dispute = await this.disputes.findOne({ where: { id }, relations: ['openedBy', 'against', 'job'] });
    if (!dispute) throw new NotFoundException('Dispute not found');
    return dispute;
  }

  async resolveDispute(id: string, dto: ResolveDisputeDto) {
    const dispute = await this.disputes.findOne({ where: { id } });
    if (!dispute) throw new NotFoundException('Dispute not found');
    dispute.status = dto.status;
    dispute.resolution = dto.resolution;
    dispute.resolvedAt = new Date();
    await this.disputes.save(dispute);
    return dispute;
  }

  async audit(actorId: string | undefined, action: string, entity: string, entityId?: string, metadata?: any, ipAddress?: string) {
    return this.auditLogs.save(
      this.auditLogs.create({ actorId, action, entity, entityId, metadata, ipAddress }),
    );
  }

  async listAuditLogs(query: { page?: number; limit?: number; entity?: string; actorId?: string }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const where: any = {};
    if (query.entity) where.entity = query.entity;
    if (query.actorId) where.actorId = query.actorId;
    const total = await this.auditLogs.count({ where });
    const items = await this.auditLogs.find({
      where,
      relations: ['actor'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async updateUserStatus(userId: string, dto: UpdateUserStatusDto) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (dto.status) user.status = dto.status as UserStatus;
    if (dto.trustScore !== undefined) user.trustScore = dto.trustScore;
    await this.users.save(user);
    await this.audit(undefined, 'USER_STATUS_UPDATED', 'User', userId, dto);
    return this.users.findOne({ where: { id: userId } });
  }
}
```

Now admin service/module. Rewrite. Need many repos. Let's update module.<|end|><|start|>start<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="command">
cd backend && cat > src/admin/admin.module.ts <<'EOF'
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Category,
  Dispute,
  ExternalFeed,
  Job,
  PlatformSetting,
  Report,
  Skill,
  Subscription,
  Transaction,
  User,
} from '../entities';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      Job,
      Category,
      Skill,
      Transaction,
      Subscription,
      Report,
      Dispute,
      ExternalFeed,
      PlatformSetting,
    ]),
  ],
  controllers: [AdminController],
  providers: [AdminService],
  exports: [AdminService],
})
export class AdminModule {}
EOF
echo done