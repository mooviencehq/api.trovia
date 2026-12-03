import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { Job, JobAttachment, JobSkill, JobStatus, JobVisibility, User } from '../entities';
import { CreateJobDto, JobQueryDto, UpdateJobDto } from './dto/jobs.dto';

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
];

function reference() {
  return `JOB-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 900 + 100)}`;
}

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
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async create(clientId: string, dto: CreateJobDto) {
    if (dto.maxBudget && dto.minBudget && dto.maxBudget < dto.minBudget) {
      throw new BadRequestException('Maximum budget cannot be below minimum');
    }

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
      radiusKm: dto.radiusKm ?? 10,
      minBudget: dto.minBudget,
      maxBudget: dto.maxBudget,
      paymentType: dto.paymentType,
      negotiable: dto.negotiable ?? false,
      experienceLevel: dto.experienceLevel,
      workersNeeded: dto.workersNeeded ?? 1,
      availability: dto.availability,
      deadline: dto.deadline ? new Date(dto.deadline) : undefined,
      duration: dto.duration,
      status: dto.publish ? JobStatus.OPEN : JobStatus.DRAFT,
      publishedAt: dto.publish ? new Date() : undefined,
      visibility: dto.visibility ?? JobVisibility.STANDARD,
      isFeatured: dto.visibility === JobVisibility.FEATURED,
      isUrgent: dto.visibility === JobVisibility.URGENT,
      isSponsored: dto.visibility === JobVisibility.SPONSORED,
      skills: dto.skillIds?.map((skillId) => ({ skillId })) as any,
      attachments: dto.attachments?.map((url) => ({ url })) as any,
    });

    const saved = await this.jobs.save(job);

    await this.users.manager.increment(
      (await import('../entities')).ClientProfile,
      { userId: clientId },
      'jobsPosted',
      1,
    ).catch(() => undefined);

    return this.jobs.findOne({ where: { id: saved.id }, relations: JOB_RELATIONS });
  }

  async list(query: JobQueryDto) {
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
      .where('job.status = :status', { status: query.status ?? JobStatus.OPEN });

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
        qb.andWhere('job.id IN (SELECT jobId FROM job_skills WHERE skillId IN (:...skillIds))', {
          skillIds,
        });
      }
    }

    const sortMap: Record<string, string> = {
      budget_high: 'job.maxBudget DESC',
      budget_low: 'job.minBudget ASC',
      deadline: 'job.deadline ASC',
    };
    qb.orderBy(sortMap[query.sort || ''] || 'job.createdAt', query.sort ? 'DESC' : 'DESC');
    if (!sortMap[query.sort || '']) qb.orderBy('job.createdAt', 'DESC');

    const total = await qb.getCount();
    const items = await qb
      .skip(query.skip)
      .take(query.limit)
      .getMany();

    return { items, meta: { total, page: query.page, limit: query.limit, totalPages: Math.ceil(total / query.limit) || 1 } };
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
      where: [{ id }, { reference: id }, { slug: id }],
      relations: JOB_RELATIONS,
    });
    if (!job) throw new NotFoundException('Job not found');

    await this.jobs.increment({ id: job.id }, 'viewCount', 1);

    if (userId) {
      const repo = this.jobs.manager.getRepository((await import('../entities')).RecentlyViewed);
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
    if (query.search) qb.andWhere('job.title ILIKE :search', { search: `%${query.search}%` });
    const total = await qb.getCount();
    const items = await qb.orderBy('job.createdAt', 'DESC').skip(query.skip).take(query.limit).getMany();
    return { items, meta: { total, page: query.page, limit: query.limit, totalPages: Math.ceil(total / query.limit) || 1 } };
  }

  private async ownedJob(clientId: string, id: string) {
    const job = await this.jobs.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    if (job.clientId !== clientId) throw new ForbiddenException('Not your job');
    return job;
  }

  async update(clientId: string, id: string, dto: UpdateJobDto) {
    const job = await this.ownedJob(clientId, id);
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
      visibility: dto.visibility ?? job.visibility,
    });
    if (dto.publish) {
      job.status = JobStatus.OPEN;
      job.publishedAt = new Date();
    }
    if (dto.skillIds?.length) {
      job.skills = dto.skillIds.map((skillId) => ({ jobId: id, skillId })) as any;
    }
    if (dto.attachments?.length) {
      job.attachments = dto.attachments.map((url) => ({ jobId: id, url })) as any;
    }
    await this.jobs.save(job);
    return this.jobs.findOne({ where: { id }, relations: JOB_RELATIONS });
  }

  async publish(clientId: string, id: string) {
    const job = await this.ownedJob(clientId, id);
    job.status = JobStatus.OPEN;
    job.publishedAt = new Date();
    await this.jobs.save(job);
    return this.jobs.findOne({ where: { id }, relations: JOB_RELATIONS });
  }

  async updateStatus(clientId: string, id: string, status: JobStatus) {
    const job = await this.ownedJob(clientId, id);
    job.status = status;
    if (status === JobStatus.COMPLETED) job.completedAt = new Date();
    await this.jobs.save(job);
    return this.jobs.findOne({ where: { id }, relations: JOB_RELATIONS });
  }

  async remove(clientId: string, id: string) {
    await this.ownedJob(clientId, id);
    await this.jobs.delete(id);
    return { message: 'Job deleted' };
  }

  async incrementApplicationCount(jobId: string) {
    await this.jobs.increment({ id: jobId }, 'applicationCount', 1);
  }
}
```

Need import ApplicationStatus? no. Need ClientProfile import for increment; used dynamic import. Fine.

But `this.users.manager.increment(ClientProfile...)` may fail if entity not registered in Users module? Job module doesn't forFeature ClientProfile. We can skip increment or import ClientProfile in jobs module. Let's add ClientProfile to jobs module forFeature and inject repository. Simpler: remove increment block; clientProfile jobsPosted not critical. But keep feature. We'll add ClientProfile repo to JobsService and increment. Let's adjust: import ClientProfile, inject `@InjectRepository(ClientProfile)`, and use `this.clientProfiles.increment({userId:clientId},'jobsPosted',1)`. Update module forFeature add ClientProfile. Let's do.<|end|><|start|>start<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="command">
cd backend && python3 - <<'PY'
p='src/jobs/jobs.module.ts'
s=open(p).read()
s=s.replace("import { Category, Job, JobAttachment, JobSkill, Skill, User } from '../entities';","import { Category, ClientProfile, Job, JobAttachment, JobSkill, Skill, User } from '../entities';")
s=s.replace("TypeOrmModule.forFeature([Job, JobSkill, JobAttachment, Category, Skill, User])","TypeOrmModule.forFeature([Job, JobSkill, JobAttachment, Category, ClientProfile, Skill, User])")
open(p,'w').write(s)

p='src/jobs/jobs.service.ts'
s=open(p).read()
s=s.replace("import { Job, JobAttachment, JobSkill, JobStatus, JobVisibility, User } from '../entities';","import { ClientProfile, Job, JobAttachment, JobSkill, JobStatus, JobVisibility, User } from '../entities';")
# add repo import/injection
s=s.replace("  constructor(\n    @InjectRepository(Job) private readonly jobs: Repository<Job>,\n    @InjectRepository(JobSkill) private readonly jobSkills: Repository<JobSkill>,\n    @InjectRepository(JobAttachment) private readonly jobAttachments: Repository<JobAttachment>,\n    @InjectRepository(User) private readonly users: Repository<User>,\n  ) {}","""  constructor(
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(JobSkill) private readonly jobSkills: Repository<JobSkill>,
    @InjectRepository(JobAttachment) private readonly jobAttachments: Repository<JobAttachment>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(ClientProfile) private readonly clientProfiles: Repository<ClientProfile>,
  ) {}""")
# replace increment block
old="""    await this.users.manager.increment(
      (await import('../entities')).ClientProfile,
      { userId: clientId },
      'jobsPosted',
      1,
    ).catch(() => undefined);"""
new="""    await this.clientProfiles.increment({ userId: clientId }, 'jobsPosted', 1).catch(() => undefined);"""
s=s.replace(old,new)
open(p,'w').write(s)
print("done")
PY