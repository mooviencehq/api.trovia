import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { AccountType, Application, ApplicationStatus, ClientProfile, SavedSearch, Job, JobAttachment, JobProgressUpdate, JobSkill, JobStatus, JobVisibility, NotificationType, RecentlyViewed, User, WorkerProfile } from '../entities';
import { PaymentsService } from '../payments/payments.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AddJobProgressDto, AgreeJobPriceDto, CreateJobDto, JobQueryDto, UpdateJobDto } from './dto/jobs.dto';
import { relationsOf } from '../common/utils/relations';
import { SettingsService } from '../settings/settings.service';

const JOB_RELATIONS = [
  'client',
  'category',
  'state',
  'lga',
  'ward',
  'community',
  'skills',
  'skills.skill',
  'attachments',
  'progress',
];

function reference() {
  return `JOB-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 900 + 100)}`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function slugify(value: string) {
  return `${value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')}-${Math.floor(Math.random() * 9000 + 1000)}`;
}

@Injectable()
export class JobsService {
  constructor(
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(JobSkill) private readonly jobSkills: Repository<JobSkill>,
    @InjectRepository(JobAttachment) private readonly jobAttachments: Repository<JobAttachment>,
    @InjectRepository(JobProgressUpdate) private readonly progressRepo: Repository<JobProgressUpdate>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Application) private readonly applications: Repository<Application>,
    private readonly payments: PaymentsService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
  ) {}

  /** Rejects text with words an admin has blocked, and says which status a published job starts in. */
  private async moderate(title?: string, description?: string) {
    const blocked = (await this.settings.get('moderation.blockedWords')) || [];
    const text = `${title ?? ''} ${description ?? ''}`.toLowerCase();
    const hit = blocked.find((w) => w && text.includes(String(w).toLowerCase()));
    if (hit) throw new BadRequestException(`Your job contains a word that isn't allowed ("${hit}"). Please rephrase it.`);
  }

  private async publishedStatus() {
    return (await this.settings.get('moderation.requireJobApproval')) ? JobStatus.PENDING_REVIEW : JobStatus.OPEN;
  }

  async create(clientId: string, dto: CreateJobDto) {
    if (dto.maxBudget && dto.minBudget && dto.maxBudget < dto.minBudget) {
      throw new BadRequestException('Maximum budget cannot be below minimum');
    }
    await this.moderate(dto.title, dto.description);
    const liveStatus = await this.publishedStatus();
    const defaultRadius = await this.settings.get('locations.defaultJobRadiusKm');

    const job = this.jobs.create({
      reference: reference(),
      slug: slugify(dto.title),
      clientId,
      title: dto.title,
      description: dto.description,
      categoryId: dto.categoryId,
      subcategoryId: dto.subcategoryId,
      stateId: dto.stateId,
      lgaId: dto.lgaId,
      wardId: dto.wardId,
      communityId: dto.communityId,
      radiusKm: dto.radiusKm ?? defaultRadius,
      minBudget: dto.minBudget,
      maxBudget: dto.maxBudget,
      paymentType: dto.paymentType,
      negotiable: dto.negotiable ?? false,
      experienceLevel: dto.experienceLevel,
      workersNeeded: dto.workersNeeded ?? 1,
      availability: dto.availability,
      deadline: dto.deadline ? new Date(dto.deadline) : undefined,
      duration: dto.duration,
      status: dto.publish ? liveStatus : JobStatus.DRAFT,
      publishedAt: dto.publish && liveStatus === JobStatus.OPEN ? new Date() : undefined,
      requestedWorkerId: dto.requestedWorkerId,
      // Promotions are paid for through /payments/jobs/:id/feature, never set here.
      visibility: JobVisibility.STANDARD,
      skills: dto.skillIds?.map((skillId) => ({ skillId })) as any,
      attachments: dto.attachments?.map((url) => ({ url })) as any,
    });

    const saved = await this.jobs.save(job);
    if (saved.status === JobStatus.OPEN) {
      if (saved.requestedWorkerId) {
        await this.notifications.create(saved.requestedWorkerId, {
          type: NotificationType.SYSTEM,
          title: 'New direct job request',
          body: `A client asked specifically for you: “${saved.title}”. Review the job and decide whether to accept.`,
          data: { jobId: saved.id },
        });
      } else {
        this.notifyMatches(saved.id);
      }
    }

    await this.users.manager.increment(
      ClientProfile,
      { userId: clientId },
      'jobsPosted',
      1,
    ).catch(() => undefined);

    return this.jobs.findOne({ where: { id: saved.id }, relations: relationsOf(JOB_RELATIONS) });
  }

  /** Ends promotions whose paid period is over. Cheap, and run before any list that ranks by them. */
  async expirePromotions() {
    await this.jobs
      .createQueryBuilder()
      .update(Job)
      .set({ isFeatured: false, isUrgent: false, isSponsored: false, visibility: JobVisibility.STANDARD })
      .where('"promotionExpiresAt" IS NOT NULL AND "promotionExpiresAt" < NOW()')
      .andWhere('("isFeatured" OR "isUrgent" OR "isSponsored")')
      .execute();
  }

  async list(query: JobQueryDto) {
    await this.expirePromotions();
    const where: any = {
      status: query.status ?? JobStatus.OPEN,
    };
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.stateId) where.stateId = query.stateId;
    if (query.lgaId) where.lgaId = query.lgaId;
    if (query.communityId) where.communityId = query.communityId;
    if (query.visibility) where.visibility = query.visibility;
    if (query.featured === 'true') where.isFeatured = true;
    if (query.urgent === 'true') where.isUrgent = true;
    if (query.minBudget) where.maxBudget = MoreThanOrEqual(query.minBudget);
    if (query.maxBudget) where.minBudget = LessThanOrEqual(query.maxBudget);
    if (query.search) {
      where.title = (query.search as any); // placeholder, handled below
    }

    let qb = this.jobs.createQueryBuilder('job');
    qb = qb.leftJoinAndSelect('job.client', 'client')
      .leftJoinAndSelect('job.category', 'category')
      .leftJoinAndSelect('job.state', 'state')
      .leftJoinAndSelect('job.lga', 'lga')
      .leftJoinAndSelect('job.ward', 'ward')
      .leftJoinAndSelect('job.community', 'community')
      .leftJoinAndSelect('job.skills', 'jobSkills')
      .leftJoinAndSelect('jobSkills.skill', 'skill')
      .leftJoinAndSelect('job.attachments', 'attachments')
      // The public list only ever shows live jobs; owners see their drafts through /jobs/mine.
      .where('job.status = :status', {
        status: query.status && [JobStatus.OPEN, JobStatus.IN_PROGRESS, JobStatus.COMPLETED].includes(query.status) ? query.status : JobStatus.OPEN,
      });

    if (query.categoryId) qb.andWhere('job.categoryId = :categoryId', { categoryId: query.categoryId });
    if (query.stateId) qb.andWhere('job.stateId = :stateId', { stateId: query.stateId });
    if (query.lgaId) qb.andWhere('job.lgaId = :lgaId', { lgaId: query.lgaId });
    if (query.communityId) qb.andWhere('job.communityId = :communityId', { communityId: query.communityId });
    if (query.visibility) qb.andWhere('job.visibility = :visibility', { visibility: query.visibility });
    if (query.featured === 'true') qb.andWhere('job.isFeatured = true');
    if (query.urgent === 'true') qb.andWhere('job.isUrgent = true');
    if (query.minBudget) qb.andWhere('job.maxBudget >= :minBudget', { minBudget: query.minBudget });
    if (query.maxBudget) qb.andWhere('job.minBudget <= :maxBudget', { maxBudget: query.maxBudget });
    if (query.search) {
      qb.andWhere('(job.title ILIKE :search OR job.description ILIKE :search)', {
        search: `%${query.search}%`,
      });
    }
    if (query.skillIds) {
      const skillIds = query.skillIds.split(',').filter(Boolean);
      if (skillIds.length) {
        qb.andWhere('job.id IN (SELECT js."jobId" FROM job_skills js WHERE js."skillId" IN (:...skillIds))', {
          skillIds,
        });
      }
    }

    // Paid promotions first (expired ones were cleared above), then the chosen order.
    qb.orderBy('job.isSponsored', 'DESC').addOrderBy('job.isFeatured', 'DESC').addOrderBy('job.isUrgent', 'DESC');
    if (query.sort === 'budget_high') qb.addOrderBy('job.maxBudget', 'DESC', 'NULLS LAST');
    else if (query.sort === 'budget_low') qb.addOrderBy('job.minBudget', 'ASC', 'NULLS LAST');
    else if (query.sort === 'deadline') qb.addOrderBy('job.deadline', 'ASC', 'NULLS LAST');
    qb.addOrderBy('job.createdAt', 'DESC');

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const [items, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();

    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  featured(limit = 6) {
    return this.jobs
      .createQueryBuilder('job')
      .leftJoinAndSelect('job.client', 'client')
      .leftJoinAndSelect('job.category', 'category')
      .leftJoinAndSelect('job.state', 'state')
      .leftJoinAndSelect('job.lga', 'lga')
      .leftJoinAndSelect('job.community', 'community')
      .leftJoinAndSelect('job.skills', 'jobSkills')
      .leftJoinAndSelect('jobSkills.skill', 'skill')
      .leftJoinAndSelect('job.attachments', 'attachments')
      .where('job.status = :status', { status: JobStatus.OPEN })
      .andWhere('(job.isFeatured = true OR job.isUrgent = true)')
      .orderBy('job.createdAt', 'DESC')
      .take(limit)
      .getMany();
  }

  async findOne(id: string, userId?: string) {
    const job = await this.jobs.findOne({
      // A non-UUID value in the id clause makes Postgres reject the whole query.
      where: UUID_RE.test(id) ? [{ id }, { reference: id }, { slug: id }] : [{ reference: id }, { slug: id }],
      relations: relationsOf(JOB_RELATIONS),
    });
    if (!job) throw new NotFoundException('Job not found');

    await this.jobs.increment({ id: job.id }, 'viewCount', 1);

    if (userId) {
      const repo = this.jobs.manager.getRepository(RecentlyViewed);
      const existing = await repo.findOne({ where: { userId, jobId: job.id } });
      if (existing) {
        existing.viewedAt = new Date();
        await repo.save(existing);
      } else {
        await repo.save(repo.create({ userId, jobId: job.id }));
      }
    }

    return job;
  }

  async myJobs(clientId: string, query: JobQueryDto) {
    const qb = this.jobs.createQueryBuilder('job')
      .leftJoinAndSelect('job.client', 'client')
      .leftJoinAndSelect('job.category', 'category')
      .leftJoinAndSelect('job.state', 'state')
      .leftJoinAndSelect('job.lga', 'lga')
      .leftJoinAndSelect('job.community', 'community')
      .leftJoinAndSelect('job.skills', 'jobSkills')
      .leftJoinAndSelect('jobSkills.skill', 'skill')
      .leftJoinAndSelect('job.attachments', 'attachments')
      .where('job.clientId = :clientId', { clientId });
    if (query.status) qb.andWhere('job.status = :status', { status: query.status });
    if (query.featured === 'true') qb.andWhere('(job.isFeatured OR job.isUrgent OR job.isSponsored)');
    if (query.search) qb.andWhere('job.title ILIKE :search', { search: `%${query.search}%` });
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const [items, total] = await qb.orderBy('job.createdAt', 'DESC').skip((page - 1) * limit).take(limit).getManyAndCount();

    // Who was hired on each job, so the client can message, pay and review them from the list.
    const ids = items.map((j) => j.id);
    const hired = ids.length
      ? await this.applications.find({
          where: { jobId: In(ids), status: ApplicationStatus.ACCEPTED },
          relations: relationsOf(['worker']),
        })
      : [];
    const withHired = items.map((job) => ({
      ...job,
      hired: hired
        .filter((a) => a.jobId === job.id)
        .map((a) => ({ applicationId: a.id, workerId: a.workerId, proposedAmount: a.proposedAmount, worker: { id: a.worker?.id, fullName: a.worker?.fullName, avatarUrl: a.worker?.avatarUrl } })),
    }));
    return { items: withHired, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  private async ownedJob(clientId: string, id: string) {
    const job = await this.jobs.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    if (job.clientId !== clientId) throw new ForbiddenException('Not your job');
    return job;
  }

  async update(clientId: string, id: string, dto: UpdateJobDto) {
    const job = await this.ownedJob(clientId, id);
    if ([JobStatus.COMPLETED, JobStatus.CANCELLED, JobStatus.ARCHIVED].includes(job.status)) {
      throw new BadRequestException(`A ${job.status.toLowerCase()} job can't be edited`);
    }
    if (dto.maxBudget && dto.minBudget && dto.maxBudget < dto.minBudget) {
      throw new BadRequestException('Maximum budget cannot be below minimum');
    }
    await this.moderate(dto.title, dto.description);
    if (dto.skillIds) {
      await this.jobSkills.delete({ jobId: id });
    }
    if (dto.attachments) {
      await this.jobAttachments.delete({ jobId: id });
    }

    Object.assign(job, {
      title: dto.title ?? job.title,
      description: dto.description ?? job.description,
      categoryId: dto.categoryId ?? job.categoryId,
      stateId: dto.stateId ?? job.stateId,
      lgaId: dto.lgaId ?? job.lgaId,
      wardId: dto.wardId ?? job.wardId,
      communityId: dto.communityId ?? job.communityId,
      radiusKm: dto.radiusKm ?? job.radiusKm,
      minBudget: dto.minBudget ?? job.minBudget,
      maxBudget: dto.maxBudget ?? job.maxBudget,
      paymentType: dto.paymentType ?? job.paymentType,
      negotiable: dto.negotiable ?? job.negotiable,
      experienceLevel: dto.experienceLevel ?? job.experienceLevel,
      workersNeeded: dto.workersNeeded ?? job.workersNeeded,
      availability: dto.availability ?? job.availability,
      deadline: dto.deadline ? new Date(dto.deadline) : job.deadline,
      duration: dto.duration ?? job.duration,
      subcategoryId: dto.subcategoryId ?? job.subcategoryId,
    });
    let wentLive = false;
    if (dto.publish && job.status === JobStatus.DRAFT) {
      job.status = await this.publishedStatus();
      if (job.status === JobStatus.OPEN) {
        job.publishedAt = new Date();
        wentLive = true;
      }
    }
    if (dto.skillIds?.length) {
      job.skills = dto.skillIds.map((skillId) => ({ jobId: id, skillId })) as any;
    }
    if (dto.attachments?.length) {
      job.attachments = dto.attachments.map((url) => ({ jobId: id, url })) as any;
    }
    await this.jobs.save(job);
    if (wentLive) this.notifyMatches(job.id);
    return this.jobs.findOne({ where: { id }, relations: relationsOf(JOB_RELATIONS) });
  }

  async publish(clientId: string, id: string) {
    const job = await this.ownedJob(clientId, id);
    if (job.status !== JobStatus.DRAFT && job.status !== JobStatus.CANCELLED) {
      throw new BadRequestException('Only drafts and cancelled jobs can be published');
    }
    await this.moderate(job.title, job.description);
    job.status = await this.publishedStatus();
    if (job.status === JobStatus.OPEN) job.publishedAt = new Date();
    await this.jobs.save(job);
    if (job.status === JobStatus.OPEN) this.notifyMatches(job.id);
    return this.jobs.findOne({ where: { id }, relations: relationsOf(JOB_RELATIONS) });
  }

  /**
   * What a client may do to their own job: close it, archive it, or put an open job back to draft.
   * Completing goes through complete() so escrow is paid out; review states belong to admins.
   */
  async updateStatus(clientId: string, id: string, status: JobStatus) {
    const job = await this.ownedJob(clientId, id);
    const allowed: Partial<Record<JobStatus, JobStatus[]>> = {
      [JobStatus.CANCELLED]: [JobStatus.DRAFT, JobStatus.PENDING_REVIEW, JobStatus.OPEN, JobStatus.IN_PROGRESS],
      [JobStatus.ARCHIVED]: [JobStatus.DRAFT, JobStatus.CANCELLED, JobStatus.COMPLETED],
      [JobStatus.DRAFT]: [JobStatus.OPEN, JobStatus.PENDING_REVIEW],
    };
    if (!allowed[status]?.includes(job.status)) {
      throw new BadRequestException(
        status === JobStatus.COMPLETED ? 'Use "Mark as complete" so the worker gets paid' : `Can't move a ${job.status.toLowerCase()} job to ${status.toLowerCase()}`,
      );
    }
    if (status === JobStatus.CANCELLED && job.status === JobStatus.IN_PROGRESS) {
      const { held } = await this.payments.escrowHeld(job.id);
      if (held > 0) throw new BadRequestException('Refund or release the escrow before cancelling this job');
    }
    job.status = status;
    await this.jobs.save(job);
    return this.jobs.findOne({ where: { id }, relations: relationsOf(JOB_RELATIONS) });
  }

  /**
   * Client confirms the work is done: the job is marked completed, the hired worker's stats are
   * updated and any money held in escrow is paid out to them.
   */
  async complete(clientId: string, id: string) {
    const job = await this.ownedJob(clientId, id);
    if (job.status !== JobStatus.IN_PROGRESS) {
      throw new BadRequestException('Only a job in progress can be marked complete');
    }
    const hired = await this.applications.find({ where: { jobId: id, status: ApplicationStatus.ACCEPTED } });
    if (!hired.length) throw new BadRequestException('No worker has been hired for this job');

    let payout: { workerAmount: number; commission: number } | null = null;
    // With one hired worker the full escrow goes to them; with several, the client releases each payment separately.
    if (hired.length === 1) {
      try {
        payout = await this.payments.releaseEscrow(clientId, id, hired[0].workerId);
      } catch (err) {
        if (!(err instanceof BadRequestException)) throw err; // nothing in escrow is fine
      }
    }

    job.status = JobStatus.COMPLETED;
    job.completedAt = new Date();
    await this.jobs.save(job);

    for (const app of hired) {
      await this.users.manager.increment(WorkerProfile, { userId: app.workerId }, 'completedJobs', 1);
      await this.notifications.create(app.workerId, {
        type: NotificationType.SYSTEM,
        title: 'Job completed',
        body: `${job.title} was marked complete.${payout ? ' Your payment has been released to your wallet.' : ''} Leave a review for the client.`,
        data: { jobId: job.id },
      });
    }
    return { job: await this.jobs.findOne({ where: { id }, relations: relationsOf(JOB_RELATIONS) }), payout };
  }

  /**
   * Client and hired pro agree the price split: materials + workmanship. Optionally adds a Trovia
   * agent to monitor the job. Materials are paid out when the job is funded; workmanship is held.
   */
  async agreePrice(clientId: string, id: string, dto: AgreeJobPriceDto) {
    const job = await this.ownedJob(clientId, id);
    if ([JobStatus.COMPLETED, JobStatus.CANCELLED, JobStatus.ARCHIVED].includes(job.status)) {
      throw new BadRequestException('This job is closed');
    }
    const materials = Math.max(0, Math.round(Number(dto.materialsCost) || 0));
    const workmanship = Math.max(0, Math.round(Number(dto.workmanshipCost) || 0));
    if (materials + workmanship <= 0) {
      throw new BadRequestException('Enter the cost of materials or workmanship');
    }
    const hired = await this.applications.find({ where: { jobId: id, status: ApplicationStatus.ACCEPTED } });
    if (!hired.length) throw new BadRequestException('Hire a pro first, then agree the price with them');
    const agentFee = await this.settings.get('fees.agentFee');
    job.materialsCost = materials;
    job.workmanshipCost = workmanship;
    job.agentMonitoring = !!dto.agentMonitoring;
    job.agentFee = job.agentMonitoring ? agentFee : 0;
    job.agreedAt = new Date();
    await this.jobs.save(job);
    for (const app of hired) {
      await this.notifications.create(app.workerId, {
        type: NotificationType.SYSTEM,
        title: 'Price split agreed',
        body: `For “${job.title}”: materials ₦${materials.toLocaleString()} and workmanship ₦${workmanship.toLocaleString()}. Materials are paid to you when the client funds the job; workmanship is held in escrow until the work is approved.`,
        data: { jobId: job.id },
      });
    }
    return this.jobs.findOne({ where: { id }, relations: relationsOf(JOB_RELATIONS) });
  }

  /** Hired pro posts photos, videos or a note to show the client how the work is going. */
  async addProgress(workerId: string, id: string, dto: AddJobProgressDto) {
    const job = await this.jobs.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    const hired = await this.applications.findOne({
      where: { jobId: id, workerId, status: ApplicationStatus.ACCEPTED },
    });
    if (!hired) throw new ForbiddenException('Only the hired pro can post progress for this job');
    if (![JobStatus.OPEN, JobStatus.IN_PROGRESS].includes(job.status)) {
      throw new BadRequestException('Progress can only be posted on an active job');
    }
    const note = (dto.note || '').trim();
    const media = (dto.media || [])
      .filter((m) => m?.url)
      .map((m) => ({ url: m.url, type: m.type === 'video' ? 'video' : 'image' }));
    if (!note && !media.length) throw new BadRequestException('Add a note or at least one photo or video');
    const update = await this.progressRepo.save(
      this.progressRepo.create({ jobId: id, workerId, note: note || undefined, media: media.length ? media : undefined }),
    );
    await this.notifications.create(job.clientId, {
      type: NotificationType.SYSTEM,
      title: 'New job progress',
      body: `Your pro posted an update on “${job.title}”. Open the job to see the photos and videos.`,
      data: { jobId: job.id },
    });
    return update;
  }

  /** Progress updates for one job: the client, the hired pro and admins can read them. */
  async progressFor(userId: string, accountType: string, id: string) {
    const job = await this.jobs.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    if (job.clientId !== userId && accountType !== AccountType.ADMIN) {
      const hired = await this.applications.findOne({
        where: { jobId: id, workerId: userId, status: ApplicationStatus.ACCEPTED },
      });
      if (!hired) throw new ForbiddenException('Not your job');
    }
    return this.progressRepo.find({ where: { jobId: id }, order: { createdAt: 'DESC' }, take: 100 });
  }

  /** Jobs the worker was hired for (accepted applications), optionally by job status. */
  async hiredJobs(workerId: string, status?: JobStatus) {
    const qb = this.applications
      .createQueryBuilder('app')
      .innerJoinAndSelect('app.job', 'job')
      .leftJoinAndSelect('job.client', 'client')
      .leftJoinAndSelect('job.category', 'category')
      .leftJoinAndSelect('job.lga', 'lga')
      .leftJoinAndSelect('job.state', 'state')
      .where('app.workerId = :workerId', { workerId })
      .andWhere('app.status = :accepted', { accepted: ApplicationStatus.ACCEPTED });
    if (status) qb.andWhere('job.status = :status', { status });
    return qb.orderBy('job.updatedAt', 'DESC').getMany();
  }

  /**
   * Sends a JOB_ALERT to people a newly live job suits: available workers in the same state who have
   * one of its skills (or its category), and anyone whose saved search with alerts matches it.
   * Runs in the background so publishing stays fast; failures are logged, never surfaced.
   */
  notifyMatches(jobId: string) {
    setImmediate(async () => {
      try {
        const job = await this.jobs.findOne({ where: { id: jobId }, relations: relationsOf(['skills', 'lga', 'state']) });
        if (!job || job.status !== JobStatus.OPEN) return;
        const skillIds = (job.skills || []).map((s) => s.skillId);
        const qb = this.users
          .createQueryBuilder('user')
          .select('user.id', 'id')
          .innerJoin('user.workerProfile', 'profile')
          .leftJoin('profile.skills', 'ws')
          .leftJoin('ws.skill', 'skill')
          .where('user.accountType IN (:...types)', { types: [AccountType.WORKER, AccountType.BOTH] })
          .andWhere('user.status = :active', { active: 'ACTIVE' })
          .andWhere('profile.isAvailable = true')
          .andWhere('user.id != :client', { client: job.clientId })
          .andWhere('user.stateId = :stateId', { stateId: job.stateId });
        if (skillIds.length) qb.andWhere('(ws.skillId IN (:...skillIds) OR skill.categoryId = :categoryId)', { skillIds, categoryId: job.categoryId });
        else qb.andWhere('skill.categoryId = :categoryId', { categoryId: job.categoryId });
        const workers: { id: string }[] = await qb.distinct(true).limit(300).getRawMany();

        const searches = await this.users.manager.find(SavedSearch, { where: { alertsEnabled: true } as any, take: 2000 });
        const text = `${job.title} ${job.description}`.toLowerCase();
        const searchers = searches
          .filter((s) => s.userId !== job.clientId)
          .filter((s) => {
            const f = (s.filters || {}) as Record<string, string>;
            if (f.categoryId && f.categoryId !== job.categoryId) return false;
            if (f.stateId && f.stateId !== job.stateId) return false;
            if (f.lgaId && f.lgaId !== job.lgaId) return false;
            return !s.query || s.query.toLowerCase().split(/\s+/).every((w) => text.includes(w));
          })
          .map((s) => s.userId);

        const where = [job.lga?.name, job.state?.name].filter(Boolean).join(', ');
        for (const userId of new Set([...workers.map((w) => w.id), ...searchers])) {
          await this.notifications.create(userId, {
            type: NotificationType.JOB_ALERT,
            title: 'New job near you',
            body: `${job.title}${where ? ` in ${where}` : ''}`,
            data: { jobId: job.id },
          });
        }
      } catch (err) {
        console.error('Job alert failed', err);
      }
    });
  }

  async remove(clientId: string, id: string) {
    const job = await this.ownedJob(clientId, id);
    // Jobs with applicants or money attached are kept for the record; cancel or archive them instead.
    if (![JobStatus.DRAFT, JobStatus.CANCELLED].includes(job.status) || (await this.applications.count({ where: { jobId: id } })) > 0) {
      throw new BadRequestException('Only drafts and cancelled jobs with no applications can be deleted. Archive it instead.');
    }
    await this.jobs.delete(id);
    return { message: 'Job deleted' };
  }

  async incrementApplicationCount(jobId: string) {
    await this.jobs.increment({ id: jobId }, 'applicationCount', 1);
  }
}
