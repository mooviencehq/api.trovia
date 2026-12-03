import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AccountType, Application, ApplicationStatus, Job, JobStatus, User } from '../entities';
import { ApplicationsQueryDto, CreateApplicationDto, UpdateApplicationDto } from './dto/applications.dto';
import { NotificationsService } from '../notifications/notifications.service';

const APP_RELATIONS = ['job', 'job.category', 'job.state', 'job.lga', 'job.community', 'worker'];

@Injectable()
export class ApplicationsService {
  constructor(
    @InjectRepository(Application) private readonly applications: Repository<Application>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly notifications: NotificationsService,
  ) {}

  apply(workerId: string, dto: CreateApplicationDto) {
    return this.create(workerId, dto);
  }

  mine(workerId: string, status?: ApplicationStatus) {
    return this.listForWorker(workerId, { status, page: 1, limit: 20, skip: 0 });
  }

  forJob(clientId: string, jobId: string, _accountType: string) {
    return this.listForJob(clientId, jobId, { page: 1, limit: 20, skip: 0 });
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
      type: 'APPLICATION',
      title: 'New application received',
      body: `${(await this.users.findOne({ where: { id: workerId } }))?.fullName ?? 'A worker'} applied to ${job.title}`,
      data: { jobId: job.id, applicationId: application.id },
    });

    return this.applications.findOne({ where: { id: application.id }, relations: APP_RELATIONS as any });
  }

  async listForWorker(workerId: string, query: ApplicationsQueryDto) {
    const where: any = { workerId };
    if (query.status) where.status = query.status;
    const total = await this.applications.count({ where });
    const items = await this.applications.find({
      where,
      relations: APP_RELATIONS as any,
      order: { createdAt: 'DESC' },
      skip: query.skip,
      take: query.limit,
    });
    return { items, meta: { total, page: query.page, limit: query.limit, totalPages: Math.ceil(total / query.limit) || 1 } };
  }

  async listForJob(clientId: string, jobId: string, query: ApplicationsQueryDto) {
    const job = await this.jobs.findOne({ where: { id: jobId } });
    if (!job || job.clientId !== clientId) throw new ForbiddenException('Not your job');
    const where: any = { jobId };
    if (query.status) where.status = query.status;
    const total = await this.applications.count({ where });
    const items = await this.applications.find({
      where,
      relations: APP_RELATIONS as any,
      order: { createdAt: 'DESC' },
      skip: query.skip,
      take: query.limit,
    });
    return { items, meta: { total, page: query.page, limit: query.limit, totalPages: Math.ceil(total / query.limit) || 1 } };
  }

  async get(clientId: string, id: string) {
    const application = await this.applications.findOne({ where: { id }, relations: APP_RELATIONS as any });
    if (!application) throw new NotFoundException('Application not found');
    const job = await this.jobs.findOne({ where: { id: application.jobId } });
    if (!job || job.clientId !== clientId) throw new ForbiddenException('Not your application');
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
    return this.applications.findOne({ where: { id }, relations: APP_RELATIONS as any });
  }

  async updateStatus(
    clientId: string,
    accountTypeOrId: AccountType | string,
    idOrDto?: string | UpdateApplicationDto,
    dtoArg?: UpdateApplicationDto,
  ) {
    const id =
      typeof idOrDto === 'string' ? idOrDto : accountTypeOrId;
    const dto =
      dtoArg ??
      (typeof idOrDto === 'object' ? idOrDto : { status: undefined });
    const application = await this.applications.findOne({ where: { id }, relations: ['job'] as any });
    if (!application) throw new NotFoundException('Application not found');
    const job = await this.jobs.findOne({ where: { id: application.jobId } });
    if (!job || job.clientId !== clientId) throw new ForbiddenException('Not your job');

    if (dto.status) application.status = dto.status;
    await this.applications.save(application);

    if (dto.status === ApplicationStatus.ACCEPTED) {
      await this.jobs.update(job.id, { status: JobStatus.IN_PROGRESS });
    }

    await this.notifications.create(application.workerId, {
      type: 'APPLICATION',
      title: `Application ${application.status}`,
      body: `Your application for ${job.title} was ${application.status.toLowerCase()}`,
      data: { jobId: job.id, applicationId: application.id },
    });

    return this.applications.findOne({ where: { id }, relations: APP_RELATIONS as any });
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
    return this.updateStatus(clientId, id, { status: ApplicationStatus.SHORTLISTED } as any);
  }
}
