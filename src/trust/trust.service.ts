import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog, Dispute, DisputeStatus, Job, Report, ReportStatus, User, UserStatus, VerificationBadge, VerificationStatus } from '../entities';
import {
  CreateDisputeDto,
  CreateReportDto,
  ResolveDisputeDto,
  ReviewVerificationDto,
  SubmitVerificationDto,
  UpdateUserStatusDto,
} from './dto/trust.dto';
import { relationsOf } from '../common/utils/relations';

@Injectable()
export class TrustService {
  constructor(
    @InjectRepository(Report) private readonly reportsRepo: Repository<Report>,
    @InjectRepository(Dispute) private readonly disputes: Repository<Dispute>,
    @InjectRepository(AuditLog) private readonly auditLogs: Repository<AuditLog>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(VerificationBadge) private readonly badges: Repository<VerificationBadge>,
  ) {}

  myBadges(userId: string) {
    return this.badges.find({ where: { userId }, order: { createdAt: 'DESC' } });
  }

  /** Files a badge request for admin review; an already pending or verified badge is not duplicated. */
  async submitVerification(userId: string, dto: SubmitVerificationDto) {
    const existing = await this.badges.findOne({ where: { userId, type: dto.type } });
    if (existing?.status === VerificationStatus.VERIFIED) {
      throw new BadRequestException('This badge is already verified');
    }
    const badge = existing ?? this.badges.create({ userId, type: dto.type });
    badge.status = VerificationStatus.PENDING;
    if (dto.documentUrl !== undefined) badge.documentUrl = dto.documentUrl;
    if (dto.note !== undefined) badge.note = dto.note;
    const saved = await this.badges.save(badge);
    await this.audit(userId, 'VERIFICATION_SUBMITTED', 'VerificationBadge', saved.id, { type: dto.type });
    return saved;
  }

  pendingVerifications() {
    return this.badges.find({
      where: { status: VerificationStatus.PENDING },
      relations: { user: true },
      order: { createdAt: 'ASC' },
    });
  }

  async reviewVerification(id: string, dto: ReviewVerificationDto) {
    const badge = await this.badges.findOne({ where: { id } });
    if (!badge) throw new NotFoundException('Verification request not found');
    badge.status = dto.status;
    badge.verifiedAt = dto.status === VerificationStatus.VERIFIED ? new Date() : (null as any);
    if (dto.note !== undefined) badge.note = dto.note;
    await this.badges.save(badge);
    await this.audit(undefined, 'VERIFICATION_REVIEWED', 'VerificationBadge', id, { status: dto.status });
    return badge;
  }

  myDisputes(userId: string) {
    return this.disputes.find({ where: [{ openedById: userId }, { againstId: userId }] as any });
  }

  allDisputes(status?: DisputeStatus) {
    return this.listDisputes({ status });
  }

  createReport(reporterId: string, dto: CreateReportDto) {
    return this.report(reporterId, dto);
  }

  reports(query: { page?: number; limit?: number; status?: ReportStatus } = {}) {
    return this.listReports(query);
  }

  async report(reporterId: string, dto: CreateReportDto) {
    return this.reportsRepo.save(
      this.reportsRepo.create({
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
    const total = await this.reportsRepo.count({ where });
    const items = await this.reportsRepo.find({
      where,
      relations: relationsOf(['reporter']),
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async updateReportStatus(id: string, status: ReportStatus) {
    const report = await this.reportsRepo.findOne({ where: { id } });
    if (!report) throw new NotFoundException('Report not found');
    report.status = status;
    await this.reportsRepo.save(report);
    return report;
  }

  async createDispute(userId: string, dto: CreateDisputeDto) {
    // The client opens against the named party; anyone else's dispute on a job is against its client.
    let againstId = dto.againstId;
    if (dto.jobId) {
      const job = await this.jobs.findOne({ where: { id: dto.jobId } });
      if (!job) throw new NotFoundException('Job not found');
      if (job.clientId !== userId) againstId = job.clientId;
    }
    if (againstId === userId) throw new BadRequestException('You cannot open a dispute against yourself');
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
    return this.disputes.findOne({ where: { id: dispute.id }, relations: relationsOf(['openedBy', 'against', 'job']) });
  }

  async listDisputes(query: { page?: number; limit?: number; status?: DisputeStatus }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: any = {};
    if (query.status) where.status = query.status;
    const total = await this.disputes.count({ where });
    const items = await this.disputes.find({
      where,
      relations: relationsOf(['openedBy', 'against', 'job']),
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async getDispute(id: string) {
    const dispute = await this.disputes.findOne({ where: { id }, relations: relationsOf(['openedBy', 'against', 'job']) });
    if (!dispute) throw new NotFoundException('Dispute not found');
    return dispute;
  }

  async resolveDispute(id: string, dto: ResolveDisputeDto) {
    const dispute = await this.disputes.findOne({ where: { id } });
    if (!dispute) throw new NotFoundException('Dispute not found');
    dispute.status = dto.status;
    if (dto.resolution !== undefined) dispute.resolution = dto.resolution;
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
      relations: relationsOf(['actor']),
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
