import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AccountType, Job, JobStatus, Review, User, UserStatus } from '../entities';
import { SettingsService } from '../settings/settings.service';

@Injectable()
export class PublicService {
  private cached: { at: number; value: unknown } | null = null;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(Review) private readonly reviewsRepo: Repository<Review>,
    private readonly settings: SettingsService,
  ) {}

  async stats() {
    // Cached for a minute: this is hit by every landing-page visit.
    if (this.cached && Date.now() - this.cached.at < 60_000) return this.cached.value;
    const workerTypes = [AccountType.WORKER, AccountType.BOTH];
    const [workers, verifiedWorkers, clients, jobsCompleted, openJobs, rating, states] = await Promise.all([
      this.users.count({ where: { accountType: In(workerTypes), status: UserStatus.ACTIVE } }),
      this.users
        .createQueryBuilder('u')
        .where('u.accountType IN (:...t)', { t: workerTypes })
        .andWhere('u.status = :s', { s: UserStatus.ACTIVE })
        .andWhere("(u.locationVerified = true OR EXISTS (SELECT 1 FROM verification_badges b WHERE b.\"userId\" = u.id AND b.status = 'VERIFIED'))")
        .getCount(),
      this.users.count({ where: { accountType: In([AccountType.CLIENT, AccountType.BOTH]), status: UserStatus.ACTIVE } }),
      this.jobs.count({ where: { status: JobStatus.COMPLETED } }),
      this.jobs.count({ where: { status: JobStatus.OPEN } }),
      this.reviewsRepo.createQueryBuilder('r').select('AVG(r.rating)', 'avg').addSelect('COUNT(r.id)', 'count').getRawOne(),
      this.users
        .createQueryBuilder('u')
        .select('COUNT(DISTINCT u.stateId)', 'count')
        .where('u.accountType IN (:...t)', { t: workerTypes })
        .andWhere('u.stateId IS NOT NULL')
        .getRawOne(),
    ]);
    const topStates = await this.users
      .createQueryBuilder('u')
      .innerJoin('u.state', 'state')
      .select('state.name', 'name')
      .addSelect('COUNT(u.id)', 'count')
      .where('u.accountType IN (:...t)', { t: workerTypes })
      .andWhere('u.status = :s', { s: UserStatus.ACTIVE })
      .groupBy('state.name')
      .orderBy('count', 'DESC')
      .limit(8)
      .getRawMany();
    const value = {
      topStates: topStates.map((r) => r.name),
      workers,
      verifiedWorkers,
      clients,
      jobsCompleted,
      openJobs,
      statesCovered: Number(states?.count ?? 0),
      averageRating: rating?.avg ? Math.round(Number(rating.avg) * 10) / 10 : null,
      reviewCount: Number(rating?.count ?? 0),
    };
    this.cached = { at: Date.now(), value };
    return value;
  }

  async featuredWorkers(limit = 3) {
    const rows = await this.users
      .createQueryBuilder('u')
      .innerJoinAndSelect('u.workerProfile', 'p')
      .leftJoinAndSelect('p.skills', 'ws')
      .leftJoinAndSelect('ws.skill', 'skill')
      .leftJoinAndSelect('u.state', 'state')
      .leftJoinAndSelect('u.lga', 'lga')
      .where('u.accountType IN (:...t)', { t: [AccountType.WORKER, AccountType.BOTH] })
      .andWhere('u.status = :s', { s: UserStatus.ACTIVE })
      .andWhere('p.isAvailable = true')
      .orderBy('p.featuredUntil', 'DESC', 'NULLS LAST')
      .addOrderBy('p.averageRating', 'DESC', 'NULLS LAST')
      .addOrderBy('p.completedJobs', 'DESC')
      .addOrderBy('u.createdAt', 'ASC')
      .take(Math.min(12, Math.max(1, limit)))
      .getMany();
    return rows.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      avatarUrl: u.avatarUrl ?? null,
      headline: u.workerProfile?.headline || u.workerProfile?.skills?.[0]?.skill?.name || null,
      skills: (u.workerProfile?.skills || []).map((s) => s.skill?.name).filter(Boolean).slice(0, 3),
      averageRating: Number(u.workerProfile?.averageRating ?? 0),
      reviewCount: u.workerProfile?.reviewCount ?? 0,
      completedJobs: u.workerProfile?.completedJobs ?? 0,
      hourlyRate: u.workerProfile?.hourlyRate ? Number(u.workerProfile.hourlyRate) : null,
      location: [u.lga?.name, u.state?.name].filter(Boolean).join(', ') || null,
      locationVerified: !!u.locationVerified,
    }));
  }

  async latestReviews(limit = 3) {
    const rows = await this.reviewsRepo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.reviewer', 'reviewer')
      .leftJoinAndSelect('reviewer.state', 'state')
      .leftJoinAndSelect('r.reviewee', 'reviewee')
      .leftJoinAndSelect('r.job', 'job')
      .leftJoinAndSelect('job.category', 'category')
      .where('r.rating >= 4')
      .andWhere("COALESCE(TRIM(r.comment), '') <> ''")
      .orderBy('r.rating', 'DESC')
      .addOrderBy('r.createdAt', 'DESC')
      .take(Math.min(9, Math.max(1, limit)))
      .getMany();
    // Public, so only a first name and initial, never contact details.
    const shortName = (n?: string) => {
      const [first, last] = (n || '').trim().split(/\s+/);
      return first ? `${first}${last ? ` ${last[0]}.` : ''}` : 'A Trovia member';
    };
    return rows.map((r) => ({
      id: r.id,
      rating: r.rating,
      comment: r.comment,
      reviewer: shortName(r.reviewer?.fullName),
      reviewerAvatar: r.reviewer?.avatarUrl ?? null,
      reviewerState: r.reviewer?.state?.name ?? null,
      about: shortName(r.reviewee?.fullName),
      category: r.job?.category?.name ?? null,
      createdAt: r.createdAt,
    }));
  }

  async pricing() {
    const keys = ['plans.prices', 'plans.freeApplicationLimit', 'fees.commissionRate', 'fees.reducedCommissionRate', 'fees.promotionPrices', 'fees.promotionDays'] as const;
    const values = await Promise.all(keys.map((k) => this.settings.get(k)));
    return Object.fromEntries(keys.map((k, i) => [k.split('.')[1], values[i]]));
  }
}
