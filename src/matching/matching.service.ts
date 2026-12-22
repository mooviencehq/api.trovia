import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThanOrEqual, Repository } from 'typeorm';
import { AccountType, Application, ApplicationStatus, Job, JobStatus, User } from '../entities';
import { relationsOf } from '../common/utils/relations';
import { SettingsService } from '../settings/settings.service';

type Weights = Record<string, number>;

/** Where a job sits and what it needs, reduced to ids for scoring. */
type JobFacts = { skillIds: string[]; categoryId?: string; stateId?: string; lgaId?: string; communityId?: string };
type WorkerFacts = {
  skillIds: string[];
  categoryIds: string[];
  stateId?: string;
  lgaId?: string;
  communityId?: string;
  isAvailable?: boolean;
  rating?: number;
};

/** Scores one worker against one job and says why, so the UI can show it. */
function score(job: JobFacts, worker: WorkerFacts, w: Weights) {
  const reasons: string[] = [];
  let total = 0;
  const shared = job.skillIds.filter((id) => worker.skillIds.includes(id)).length;
  if (shared) {
    total += shared * (w.skill ?? 25);
    reasons.push(`${shared} matching skill${shared > 1 ? 's' : ''}`);
  } else if (job.categoryId && worker.categoryIds.includes(job.categoryId)) {
    total += Math.round((w.skill ?? 25) / 2);
    reasons.push('Works in this category');
  }
  if (job.communityId && job.communityId === worker.communityId) {
    total += w.community ?? 25;
    reasons.push('Same community');
  } else if (job.lgaId && job.lgaId === worker.lgaId) {
    total += w.lga ?? 20;
    reasons.push('Same LGA');
  } else if (job.stateId && job.stateId === worker.stateId) {
    total += w.state ?? 30;
    reasons.push('Same state');
  }
  if (worker.isAvailable) {
    total += w.available ?? 10;
    reasons.push('Available now');
  }
  if (worker.rating) total += Math.round(worker.rating * (w.rating ?? 5));
  return { score: total, reasons };
}

@Injectable()
export class MatchingService {
  constructor(
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Application) private readonly applications: Repository<Application>,
    private readonly settings: SettingsService,
  ) {}

  private async workerFacts(userId: string): Promise<WorkerFacts | null> {
    const user = await this.users.findOne({
      where: { id: userId },
      relations: relationsOf(['workerProfile', 'workerProfile.skills', 'workerProfile.skills.skill']),
    });
    if (!user) return null;
    const skills = user.workerProfile?.skills || [];
    return {
      skillIds: skills.map((s) => s.skillId),
      categoryIds: [...new Set(skills.map((s) => s.skill?.categoryId).filter(Boolean) as string[])],
      stateId: user.stateId,
      lgaId: user.lgaId,
      communityId: user.communityId,
      isAvailable: user.workerProfile?.isAvailable,
      rating: user.workerProfile?.averageRating,
    };
  }

  private jobFacts(job: Job): JobFacts {
    return {
      skillIds: (job.skills || []).map((s: any) => s.skillId),
      categoryId: job.categoryId,
      stateId: job.stateId,
      lgaId: job.lgaId,
      communityId: job.communityId,
    };
  }

  /** Open jobs ranked for the signed-in worker, with the reasons each one fits. */
  async recommendations(userId: string, limit = 10) {
    const worker = await this.workerFacts(userId);
    if (!worker) return [];
    const [weights, minimum] = await Promise.all([this.settings.get('matching.weights'), this.settings.get('matching.minimumScore')]);
    const applied = await this.applications.find({ where: { workerId: userId }, select: { jobId: true } });
    const appliedIds = new Set(applied.map((a) => a.jobId));

    const open = await this.jobs.find({
      where: { status: JobStatus.OPEN },
      relations: relationsOf(['client', 'category', 'state', 'lga', 'community', 'skills', 'skills.skill']),
      order: { createdAt: 'DESC' },
      take: 300,
    });
    return open
      .filter((job) => job.clientId !== userId && !appliedIds.has(job.id))
      .map((job) => ({ job, ...score(this.jobFacts(job), worker, weights) }))
      .filter((m) => m.score >= minimum)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.min(50, limit));
  }

  /** The best workers for a job, for its client or an admin. */
  async candidates(userId: string, accountType: string, jobId: string, limit = 10) {
    const job = await this.jobs.findOne({ where: { id: jobId }, relations: relationsOf(['skills']) });
    if (!job) throw new NotFoundException('Job not found');
    if (job.clientId !== userId && accountType !== AccountType.ADMIN) throw new ForbiddenException('Not your job');
    const facts = this.jobFacts(job);
    const [weights, minimum] = await Promise.all([this.settings.get('matching.weights'), this.settings.get('matching.minimumScore')]);

    const qb = this.users
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.workerProfile', 'profile')
      .leftJoinAndSelect('profile.skills', 'workerSkills')
      .leftJoinAndSelect('workerSkills.skill', 'skill')
      .leftJoinAndSelect('user.state', 'state')
      .leftJoinAndSelect('user.lga', 'lga')
      .where('user.accountType IN (:...types)', { types: [AccountType.WORKER, AccountType.BOTH] })
      .andWhere('user.status = :active', { active: 'ACTIVE' })
      .andWhere('user.id != :me', { me: job.clientId });
    // Narrow the pool to people who are nearby or have the skills; everyone else scores too low anyway.
    const near: string[] = [];
    if (facts.stateId) near.push('user.stateId = :stateId');
    if (facts.skillIds.length) near.push('workerSkills.skillId IN (:...skillIds)');
    if (facts.categoryId) near.push('skill.categoryId = :categoryId');
    if (near.length) qb.andWhere(`(${near.join(' OR ')})`, { stateId: facts.stateId, skillIds: facts.skillIds, categoryId: facts.categoryId });
    const workers = await qb.take(500).getMany();

    return workers
      .map((worker) => {
        const skills = worker.workerProfile?.skills || [];
        const result = score(facts, {
          skillIds: skills.map((s) => s.skillId),
          categoryIds: skills.map((s) => s.skill?.categoryId).filter(Boolean) as string[],
          stateId: worker.stateId,
          lgaId: worker.lgaId,
          communityId: worker.communityId,
          isAvailable: worker.workerProfile?.isAvailable,
          rating: worker.workerProfile?.averageRating,
        }, weights);
        return { worker, ...result };
      })
      .filter((m) => m.score >= minimum)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.min(50, limit));
  }

  /** Platform-wide matching health for admins: supply, demand and how applications convert. */
  async activity(query: { page?: number; limit?: number } = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const since = new Date(Date.now() - 7 * 86_400_000);
    const [openJobs, availableWorkers, applications7d, accepted7d, [items, total]] = await Promise.all([
      this.jobs.count({ where: { status: JobStatus.OPEN } }),
      this.users
        .createQueryBuilder('user')
        .innerJoin('user.workerProfile', 'profile')
        .where('profile.isAvailable = true')
        .andWhere('user.status = :active', { active: 'ACTIVE' })
        .getCount(),
      this.applications.count({ where: { createdAt: MoreThanOrEqual(since) } }),
      this.applications.count({ where: { createdAt: MoreThanOrEqual(since), status: ApplicationStatus.ACCEPTED } }),
      this.applications.findAndCount({
        relations: relationsOf(['job', 'job.category', 'job.lga', 'worker', 'worker.lga']),
        order: { createdAt: 'DESC' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      stats: {
        openJobs,
        availableWorkers,
        applications7d,
        accepted7d,
        acceptRate: applications7d ? accepted7d / applications7d : 0,
        workersPerJob: openJobs ? availableWorkers / openJobs : availableWorkers,
      },
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 },
    };
  }

  /** Top available workers by rating, for discovery surfaces. */
  suggestedWorkers(limit = 10) {
    return this.users
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.workerProfile', 'workerProfile')
      .leftJoinAndSelect('user.state', 'state')
      .leftJoinAndSelect('user.lga', 'lga')
      .where('user.accountType IN (:...types)', { types: [AccountType.WORKER, AccountType.BOTH] })
      .andWhere('workerProfile.isAvailable = true')
      .orderBy('workerProfile.featuredUntil', 'DESC', 'NULLS LAST')
      .addOrderBy('workerProfile.averageRating', 'DESC')
      .take(Math.min(50, limit))
      .getMany();
  }
}
