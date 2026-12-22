import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThanOrEqual, Repository } from 'typeorm';
import { AccountType, Application, ApplicationStatus, Job, JobStatus, NotificationType, SubscriptionPlan, User } from '../entities';
import { ApplicationsQueryDto, CreateApplicationDto, UpdateApplicationDto } from './dto/applications.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { SettingsService } from '../settings/settings.service';
import { relationsOf } from '../common/utils/relations';

const APP_RELATIONS = ['job', 'job.category', 'job.state', 'job.lga', 'job.community', 'job.client', 'worker', 'worker.workerProfile'];

@Injectable()
export class ApplicationsService {
  constructor(
    @InjectRepository(Application) private readonly applications: Repository<Application>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly notifications: NotificationsService,
    private readonly payments: PaymentsService,
    private readonly settings: SettingsService,
  ) {}

  apply(workerId: string, dto: CreateApplicationDto) {
    return this.create(workerId, dto);
  }

  mine(workerId: string, status?: ApplicationStatus, page = 1, limit = 50) {
    return this.listForWorker(workerId, { status, page, limit, skip: (page - 1) * limit } as ApplicationsQueryDto);
  }

  forJob(clientId: string, jobId: string, accountType: string, status?: ApplicationStatus) {
    return this.listForJob(clientId, jobId, { status, page: 1, limit: 100, skip: 0 } as ApplicationsQueryDto, accountType === AccountType.ADMIN);
  }

  findOne(workerId: string, id: string) {
    return this.get(workerId, id);
  }

  async create(workerId: string, dto: CreateApplicationDto) {
    const job = await this.jobs.findOne({ where: { id: dto.jobId } });
    if (!job || job.status !== JobStatus.OPEN) {
      throw new BadRequestException('Job is not open');
    }
    if (job.clientId === workerId) {
      throw new BadRequestException('You cannot apply to your own job');
    }

    const existing = await this.applications.findOne({
      where: { jobId: dto.jobId, workerId },
    });
    if (existing) throw new ConflictException('You have already applied to this job');

    // Free plan: a monthly cap on applications (Professional and Business are unlimited).
    if ((await this.payments.planFor(workerId)) === SubscriptionPlan.FREE) {
      const limit = await this.settings.get('plans.freeApplicationLimit');
      const start = new Date();
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      const used = await this.applications.count({ where: { workerId, createdAt: MoreThanOrEqual(start) } });
      if (used >= limit) {
        throw new ForbiddenException(
          `You've used all ${limit} applications on the free plan this month. Upgrade to Professional for unlimited applications.`,
        );
      }
    }

    const application = await this.applications.save(
      this.applications.create({
        jobId: dto.jobId,
        workerId,
        coverLetter: dto.coverLetter,
        proposedAmount: dto.proposedAmount,
        status: ApplicationStatus.SUBMITTED,
      }),
    );

    await this.jobs.increment({ id: dto.jobId }, 'applicationCount', 1);

    await this.notifications.create(job.clientId, {
      type: NotificationType.APPLICATION,
      title: 'New application received',
      body: `${(await this.users.findOne({ where: { id: workerId } }))?.fullName ?? 'A worker'} applied to ${job.title}`,
      data: { jobId: job.id, applicationId: application.id },
    });

    return this.applications.findOne({ where: { id: application.id }, relations: relationsOf(APP_RELATIONS) });
  }

  async listForWorker(workerId: string, query: ApplicationsQueryDto) {
    const where: any = { workerId };
    if (query.status) where.status = query.status;
    const total = await this.applications.count({ where });
    const items = await this.applications.find({
      where,
      relations: relationsOf(APP_RELATIONS),
      order: { createdAt: 'DESC' },
      skip: query.skip,
      take: query.limit,
    });
    return { items, meta: { total, page: query.page, limit: query.limit, totalPages: Math.ceil(total / query.limit) || 1 } };
  }

  async listForJob(clientId: string, jobId: string, query: ApplicationsQueryDto, isAdmin = false) {
    const job = await this.jobs.findOne({ where: { id: jobId } });
    if (!job || (job.clientId !== clientId && !isAdmin)) throw new ForbiddenException('Not your job');
    const where: any = { jobId };
    if (query.status) where.status = query.status;
    const total = await this.applications.count({ where });
    const items = await this.applications.find({
      where,
      relations: relationsOf(APP_RELATIONS),
      order: { createdAt: 'DESC' },
      skip: query.skip,
      take: query.limit,
    });
    return { items, meta: { total, page: query.page, limit: query.limit, totalPages: Math.ceil(total / query.limit) || 1 } };
  }

  async get(clientId: string, id: string) {
    const application = await this.applications.findOne({ where: { id }, relations: relationsOf(APP_RELATIONS) });
    if (!application) throw new NotFoundException('Application not found');
    const job = await this.jobs.findOne({ where: { id: application.jobId } });
    // The applicant and the job's client can both open it.
    if (!job || (job.clientId !== clientId && application.workerId !== clientId)) {
      throw new ForbiddenException('Not your application');
    }
    return application;
  }

  async update(workerId: string, id: string, dto: UpdateApplicationDto) {
    const application = await this.applications.findOne({ where: { id } });
    if (!application || application.workerId !== workerId) {
      throw new ForbiddenException('Not your application');
    }
    if (dto.coverLetter !== undefined) application.coverLetter = dto.coverLetter;
    if (dto.proposedAmount !== undefined) application.proposedAmount = dto.proposedAmount;
    await this.applications.save(application);
    return this.applications.findOne({ where: { id }, relations: relationsOf(APP_RELATIONS) });
  }

  /** Lets the job's client (or an admin) move an application through review. */
  async updateStatus(
    actorId: string,
    accountType: AccountType | undefined,
    id: string,
    status: ApplicationStatus,
  ) {
    if (status === ApplicationStatus.WITHDRAWN) {
      throw new BadRequestException('Only the applicant can withdraw an application');
    }
    const dto = { status };
    const clientId = actorId;
    const application = await this.applications.findOne({ where: { id }, relations: relationsOf(['job']) });
    if (!application) throw new NotFoundException('Application not found');
    const job = await this.jobs.findOne({ where: { id: application.jobId } });
    if (!job) throw new NotFoundException('Job not found');
    if (job.clientId !== clientId && accountType !== AccountType.ADMIN) {
      throw new ForbiddenException('Not your job');
    }

    if (dto.status) application.status = dto.status;
    await this.applications.save(application);

    if (dto.status === ApplicationStatus.ACCEPTED) {
      await this.jobs.update(job.id, { status: JobStatus.IN_PROGRESS });
    }

    await this.notifications.create(application.workerId, {
      type: NotificationType.APPLICATION,
      title: `Application ${application.status}`,
      body: `Your application for ${job.title} was ${application.status.toLowerCase()}`,
      data: { jobId: job.id, applicationId: application.id },
    });

    return this.applications.findOne({ where: { id }, relations: relationsOf(APP_RELATIONS) });
  }

  async withdraw(workerId: string, id: string) {
    const application = await this.applications.findOne({ where: { id } });
    if (!application || application.workerId !== workerId) {
      throw new ForbiddenException('Not your application');
    }
    application.status = ApplicationStatus.WITHDRAWN;
    await this.applications.save(application);
    return { message: 'Application withdrawn' };
  }

  async shortlist(clientId: string, id: string) {
    return this.updateStatus(clientId, undefined, id, ApplicationStatus.SHORTLISTED);
  }

  /** Every application on the client's own jobs, newest first. */
  async received(
    clientId: string,
    query: { status?: ApplicationStatus; jobId?: string; search?: string; page?: number; limit?: number },
  ) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const qb = this.applications
      .createQueryBuilder('app')
      .innerJoinAndSelect('app.job', 'job')
      .leftJoinAndSelect('job.category', 'category')
      .leftJoinAndSelect('job.lga', 'lga')
      .leftJoinAndSelect('job.state', 'state')
      .leftJoinAndSelect('app.worker', 'worker')
      .leftJoinAndSelect('worker.workerProfile', 'workerProfile')
      .leftJoinAndSelect('worker.lga', 'workerLga')
      .where('job.clientId = :clientId', { clientId });
    if (query.status) qb.andWhere('app.status = :status', { status: query.status });
    if (query.jobId) qb.andWhere('app.jobId = :jobId', { jobId: query.jobId });
    if (query.search) {
      qb.andWhere('(worker.fullName ILIKE :q OR job.title ILIKE :q)', { q: `%${query.search}%` });
    }
    const [items, total] = await qb
      .orderBy('app.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }
}
