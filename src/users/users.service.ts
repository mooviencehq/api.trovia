import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { AccountType } from '../entities';
import {
  Application,
  ApprenticeProfile,
  ClientProfile,
  Job,
  JobStatus,
  Notification,
  ApplicationStatus,
  PortfolioItem,
  RecentlyViewed,
  Review,
  SavedWorker,
  Community,
  AccountType as AccountTypeEnum,
  NotificationType,
  SavedJob,
  SavedSearch,
  Skill,
  SkillSuggestion,
  User,
  Wallet,
  WorkerProfile,
  WorkerSkill,
} from '../entities';
import {
  AddSkillDto,
  CreateSavedSearchDto,
  PortfolioItemDto,
  SuggestSkillDto,
  UpdateApprenticeProfileDto,
  UpdateClientProfileDto,
  UpdateUserDto,
  UpdateWorkerProfileDto,
} from './dto/users.dto';
import { relationsOf } from '../common/utils/relations';
import { SettingsService } from '../settings/settings.service';

const USER_RELATIONS = [
  'workerProfile',
  'workerProfile.skills',
  'workerProfile.skills.skill',
  'workerProfile.skills.skill.category',
  'workerProfile.portfolio',
    'clientProfile',
  'apprenticeProfile',
  'badges',
  'wallet',
  'state',
  'lga',
  'ward',
  'community',
];

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(WorkerProfile) private readonly workerProfiles: Repository<WorkerProfile>,
    @InjectRepository(ClientProfile) private readonly clientProfiles: Repository<ClientProfile>,
    @InjectRepository(WorkerSkill) private readonly workerSkills: Repository<WorkerSkill>,
    @InjectRepository(Skill) private readonly skills: Repository<Skill>,
    @InjectRepository(SkillSuggestion) private readonly skillSuggestions: Repository<SkillSuggestion>,
    @InjectRepository(PortfolioItem) private readonly portfolio: Repository<PortfolioItem>,
    @InjectRepository(SavedJob) private readonly savedJobsRepo: Repository<SavedJob>,
    @InjectRepository(SavedSearch) private readonly savedSearchesRepo: Repository<SavedSearch>,
    @InjectRepository(Wallet) private readonly wallets: Repository<Wallet>,
    @InjectRepository(SavedWorker) private readonly savedWorkersRepo: Repository<SavedWorker>,
    private readonly settings: SettingsService,
  ) {}

  async me(userId: string) {
    const user = await this.users.findOne({ where: { id: userId }, relations: relationsOf(USER_RELATIONS) });
    if (!user) throw new NotFoundException('User not found');
    const { passwordHash, twoFactorSecret, ...safe } = user as any;
    return safe;
  }

  /** Profile anyone can view: no contact details, wallet or settings. */
  async findPublicProfile(id: string) {
    const user = await this.users.findOne({
      where: { id },
      relations: relationsOf([
        'workerProfile',
        'workerProfile.skills',
        'workerProfile.skills.skill',
        'workerProfile.portfolio',
        'clientProfile',
        'badges',
        'state',
        'lga',
        'community',
      ]),
    });
    if (!user) throw new NotFoundException('User not found');
    const reviews = await this.users.manager.find(Review, {
      where: { revieweeId: id },
      relations: relationsOf(['reviewer', 'job']),
      order: { createdAt: 'DESC' },
      take: 20,
    });
    const {
      passwordHash,
      twoFactorSecret,
      email,
      phone,
      notificationPreferences,
      socialProviderId,
      address,
      latitude,
      longitude,
      ...safe
    } = user as any;
    return {
      ...safe,
      badges: (user.badges ?? []).filter((b) => b.status === 'VERIFIED').map(({ documentUrl, note, ...b }: any) => b),
      reviews: reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt,
        job: r.job ? { id: r.job.id, title: r.job.title } : null,
        reviewer: r.reviewer ? { id: r.reviewer.id, fullName: r.reviewer.fullName, avatarUrl: r.reviewer.avatarUrl } : null,
      })),
    };
  }

  async updateMe(userId: string, dto: UpdateUserDto) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    Object.assign(user, {
      fullName: dto.fullName ?? user.fullName,
      email: dto.email?.toLowerCase() ?? user.email,
      phone: dto.phone ?? user.phone,
      address: dto.address !== undefined ? (dto.address.trim() || null) : user.address,
      avatarUrl: dto.avatarUrl ?? user.avatarUrl,
      accountType: dto.accountType ?? user.accountType,
    });
    await this.users.save(user);
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      address: user.address,
      avatarUrl: user.avatarUrl,
      accountType: user.accountType,
    };
  }

  private async ensureWorker(userId: string) {
    let profile = await this.workerProfiles.findOne({ where: { userId } });
    if (!profile) {
      profile = this.workerProfiles.create({ userId });
      await this.workerProfiles.save(profile);
    }
    return profile;
  }

  async updateWorkerProfile(userId: string, dto: UpdateWorkerProfileDto) {
    const profile = await this.ensureWorker(userId);
    const { skillIds, ...data } = dto;
    Object.assign(profile, data);
    await this.workerProfiles.save(profile);

    if (skillIds) {
      await this.workerSkills.delete({ workerId: profile.id });
      if (skillIds.length) {
        await this.workerSkills.save(
          skillIds.map((skillId) =>
            this.workerSkills.create({ workerId: profile.id, skillId }),
          ),
        );
      }
    }

    if (dto.headline || dto.bio) {
      const user = await this.users.findOne({ where: { id: userId } });
      if (user) {
        user.accountType = AccountType.BOTH;
        await this.users.save(user);
      }
    }

    return this.workerProfiles.findOne({
      where: { userId },
      relations: relationsOf(['skills', 'skills.skill', 'portfolio']),
    });
  }

  async updateClientProfile(userId: string, dto: UpdateClientProfileDto) {
    let profile = await this.clientProfiles.findOne({ where: { userId } });
    if (!profile) {
      profile = this.clientProfiles.create({ userId, ...dto });
    } else {
      Object.assign(profile, dto);
    }
    await this.clientProfiles.save(profile);
    return profile;
  }

  private async ensureApprentice(userId: string) {
    let profile = await this.users.manager.findOne(ApprenticeProfile, { where: { userId } });
    if (!profile) {
      profile = this.users.manager.create(ApprenticeProfile, { userId });
      await this.users.manager.save(ApprenticeProfile, profile);
    }
    return profile;
  }

  async updateApprenticeProfile(userId: string, dto: UpdateApprenticeProfileDto) {
    const profile = await this.ensureApprentice(userId);
    Object.assign(profile, dto);
    await this.users.manager.save(ApprenticeProfile, profile);
    return profile;
  }

  async addSkill(userId: string, dto: AddSkillDto) {
    const worker = await this.ensureWorker(userId);
    const skill = await this.skills.findOne({ where: { id: dto.skillId } });
    if (!skill) throw new NotFoundException('Skill not found');
    const existing = await this.workerSkills.findOne({
      where: { workerId: worker.id, skillId: dto.skillId },
    });
    if (existing) {
      if (dto.level !== undefined) existing.level = dto.level;
      return this.workerSkills.save(existing);
    }
    return this.workerSkills.save(
      this.workerSkills.create({ workerId: worker.id, skillId: dto.skillId, level: dto.level }),
    );
  }

  async removeSkill(userId: string, skillId: string) {
    const worker = await this.ensureWorker(userId);
    await this.workerSkills.delete({ workerId: worker.id, skillId });
    return { message: 'Skill removed' };
  }

  async suggestSkill(userId: string, dto: SuggestSkillDto) {
    const name = dto.name?.trim().replace(/\s+/g, ' ');
    if (!name || name.length < 2) throw new BadRequestException('Enter the name of the skill');
    if (name.length > 80) throw new BadRequestException('Skill name is too long');
    const existing = await this.skills.findOne({ where: { name } });
    if (existing) throw new BadRequestException('That skill is already on the list');
    const saved = await this.skillSuggestions.save(this.skillSuggestions.create({ userId, name }));
    return { id: saved.id, name: saved.name, message: 'Thanks. Our team will review your suggestion.' };
  }

  async addPortfolioItem(userId: string, dto: PortfolioItemDto) {
    const worker = await this.ensureWorker(userId);
    return this.portfolio.save(this.portfolio.create({ workerId: worker.id, ...dto }));
  }

  async removePortfolioItem(userId: string, itemId: string) {
    const worker = await this.ensureWorker(userId);
    const item = await this.portfolio.findOne({ where: { id: itemId, workerId: worker.id } });
    if (!item) throw new NotFoundException('Portfolio item not found');
    await this.portfolio.delete(itemId);
    return { message: 'Portfolio item removed' };
  }

  async savedJobs(userId: string) {
    return this.savedJobsRepo.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      relations: relationsOf(['job', 'job.category', 'job.state', 'job.lga', 'job.community', 'job.client']),
    });
  }

  async saveJob(userId: string, jobId: string) {
    const existing = await this.savedJobsRepo.findOne({ where: { userId, jobId } });
    if (existing) return existing;
    return this.savedJobsRepo.save(this.savedJobsRepo.create({ userId, jobId }));
  }

  async unsaveJob(userId: string, jobId: string) {
    await this.savedJobsRepo.delete({ userId, jobId });
    return { message: 'Job removed from saved' };
  }

  async recentlyViewed(userId: string) {
    return this.savedJobsRepo.manager.find(RecentlyViewed, {
      where: { userId },
      order: { viewedAt: 'DESC' },
      take: 20,
      relations: relationsOf(['job', 'job.category', 'job.state', 'job.lga', 'job.community']),
    });
  }

  async savedSearches(userId: string) {
    return this.savedSearchesRepo.find({ where: { userId }, order: { createdAt: 'DESC' } });
  }

  async createSavedSearch(userId: string, dto: CreateSavedSearchDto) {
    return this.savedSearchesRepo.save(
      this.savedSearchesRepo.create({
        userId,
        name: dto.name,
        query: dto.query,
        filters: dto.filters ?? {},
        alertsEnabled: dto.alertsEnabled ?? true,
      }),
    );
  }

  async deleteSavedSearch(userId: string, id: string) {
    const found = await this.savedSearchesRepo.findOne({ where: { id, userId } });
    if (!found) throw new NotFoundException('Saved search not found');
    await this.savedSearchesRepo.delete(id);
    return { message: 'Saved search deleted' };
  }

  /** Counts for the worker and client overviews, so neither needs several calls. */
  async dashboardStats(userId: string) {
    const m = this.users.manager;
    const user = await this.users.findOne({
      where: { id: userId },
      relations: relationsOf(['workerProfile', 'workerProfile.skills', 'workerProfile.portfolio', 'clientProfile', 'badges']),
    });
    if (!user) throw new NotFoundException('User not found');
    const pendingStatuses = [ApplicationStatus.SUBMITTED, ApplicationStatus.SHORTLISTED, ApplicationStatus.INTERVIEW];
    const [
      applications, pendingApplications, acceptedApplications, activeWork, wallet, unreadNotifications,
      openJobs, inProgressJobs, completedJobs, draftJobs, toReview, totalApplicants,
    ] = await Promise.all([
      m.count(Application, { where: { workerId: userId } }),
      m.count(Application, { where: { workerId: userId, status: In(pendingStatuses) } }),
      m.count(Application, { where: { workerId: userId, status: ApplicationStatus.ACCEPTED } }),
      m.count(Application, { where: { workerId: userId, status: ApplicationStatus.ACCEPTED, job: { status: JobStatus.IN_PROGRESS } } }),
      this.wallets.findOne({ where: { userId } }),
      m.count(Notification, { where: { userId, readAt: IsNull() } }),
      m.count(Job, { where: { clientId: userId, status: In([JobStatus.OPEN, JobStatus.PENDING_REVIEW]) } }),
      m.count(Job, { where: { clientId: userId, status: JobStatus.IN_PROGRESS } }),
      m.count(Job, { where: { clientId: userId, status: JobStatus.COMPLETED } }),
      m.count(Job, { where: { clientId: userId, status: JobStatus.DRAFT } }),
      m.count(Application, { where: { job: { clientId: userId }, status: ApplicationStatus.SUBMITTED } }),
      m.count(Application, { where: { job: { clientId: userId } } }),
    ]);

    const [
      shortlistedApplications, interviewApplications, rejectedApplications, completedWork,
      cancelledJobs, featuredJobs, shortlistedByClient, hiredByClient, interviewsByClient,
    ] = await Promise.all([
      m.count(Application, { where: { workerId: userId, status: ApplicationStatus.SHORTLISTED } }),
      m.count(Application, { where: { workerId: userId, status: ApplicationStatus.INTERVIEW } }),
      m.count(Application, { where: { workerId: userId, status: ApplicationStatus.REJECTED } }),
      m.count(Application, { where: { workerId: userId, status: ApplicationStatus.ACCEPTED, job: { status: JobStatus.COMPLETED } } }),
      m.count(Job, { where: { clientId: userId, status: JobStatus.CANCELLED } }),
      m.count(Job, { where: { clientId: userId, isFeatured: true } }),
      m.count(Application, { where: { job: { clientId: userId }, status: ApplicationStatus.SHORTLISTED } }),
      m.count(Application, { where: { job: { clientId: userId }, status: ApplicationStatus.ACCEPTED } }),
      m.count(Application, { where: { job: { clientId: userId }, status: ApplicationStatus.INTERVIEW } }),
    ]);

    const wp = user.workerProfile;
    const verified = (user.badges || []).filter((b) => b.status === 'VERIFIED').map((b) => b.type);
    // What is still missing from a worker profile, in the order it matters to clients.
    const checklist = [
      { key: 'photo', label: 'Add a profile photo', done: !!user.avatarUrl, href: '/dashboard/settings' },
      { key: 'headline', label: 'Write a headline and bio', done: !!(wp?.headline && wp?.bio), href: '/dashboard/profile' },
      { key: 'skills', label: 'Add your skills', done: (wp?.skills?.length ?? 0) > 0, href: '/dashboard/profile/skills' },
      { key: 'location', label: 'Verify your location', done: !!user.locationVerified, href: '/dashboard/settings/location' },
      { key: 'portfolio', label: 'Show past work', done: (wp?.portfolio?.length ?? 0) > 0, href: '/dashboard/profile/portfolio' },
      { key: 'id', label: 'Verify your ID', done: verified.includes('ID' as any), href: '/dashboard/profile/verification' },
    ];
    const done = checklist.filter((c) => c.done).length;

    return {
      // worker
      applications,
      pendingApplications,
      acceptedApplications,
      shortlistedApplications,
      interviewApplications,
      rejectedApplications,
      activeWork,
      completedWork,
      completedByWorker: wp?.completedJobs ?? 0,
      totalEarnings: wp?.totalEarnings ?? 0,
      rating: wp?.averageRating ?? 0,
      reviewCount: wp?.reviewCount ?? 0,
      isAvailable: wp?.isAvailable ?? false,
      profileCompletion: Math.round((done / checklist.length) * 100),
      checklist,
      // client
      openJobs,
      inProgressJobs,
      activeJobs: inProgressJobs,
      completedJobs,
      draftJobs,
      cancelledJobs,
      featuredJobs,
      shortlistedByClient,
      interviewsByClient,
      hiredByClient,
      applicationsToReview: toReview,
      totalApplicants,
      totalSpent: user.clientProfile?.totalSpent ?? 0,
      clientRating: user.clientProfile?.averageRating ?? 0,
      // shared
      balance: wallet?.balance ?? 0,
      availableBalance: wallet?.availableBalance ?? 0,
      unreadNotifications,
      locationVerified: user.locationVerified,
      verifiedBadges: verified,
    };
  }


  async updateLocation(
    userId: string,
    dto: {
      stateId: string;
      lgaId: string;
      wardId?: string;
      communityId?: string;
      address?: string;
      latitude?: number;
      longitude?: number;
    },
  ) {
    if (!dto.stateId || !dto.lgaId) {
      throw new BadRequestException('State and LGA are required');
    }
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    user.stateId = dto.stateId;
    user.lgaId = dto.lgaId;
    // A location without a ward or community clears the previous one.
    user.wardId = dto.wardId ?? (null as unknown as string);
    user.communityId = dto.communityId ?? (null as unknown as string);
    user.address = dto.address !== undefined ? (dto.address.trim() || null) : (user.address ?? null);
    user.latitude = dto.latitude ?? user.latitude;
    user.longitude = dto.longitude ?? user.longitude;
    // Verified only when the device's GPS fix is within the admin-set radius of the chosen community.
    const radiusKm = await this.settings.get('locations.verificationRadiusKm');
    let verified = false;
    if (dto.communityId && dto.latitude != null && dto.longitude != null) {
      const community = await this.users.manager.findOne(Community, { where: { id: dto.communityId } });
      if (community?.latitude != null && community?.longitude != null) {
        verified = distanceKm(dto.latitude, dto.longitude, community.latitude, community.longitude) <= radiusKm;
      }
    }
    user.locationVerified = verified;
    user.locationVerifiedAt = verified ? new Date() : (null as unknown as Date);
    user.lastLocationCheckAt = new Date();
    await this.users.save(user);
    return {
      id: user.id,
      stateId: user.stateId,
      lgaId: user.lgaId,
      wardId: user.wardId,
      communityId: user.communityId,
      address: user.address,
      locationVerified: user.locationVerified,
      locationVerifiedAt: user.locationVerifiedAt,
    };
  }

  /** Public directory of pros for clients: filter by text, skill, category and area; best rated first. */
  async searchWorkers(query: {
    search?: string;
    skillId?: string;
    categoryId?: string;
    stateId?: string;
    lgaId?: string;
    available?: string;
    verified?: string;
    acceptingApprentices?: string;
    sort?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
    // Paid placement ends with the plan.
    await this.users.manager.query('UPDATE worker_profiles SET "featuredUntil" = NULL WHERE "featuredUntil" < NOW()');
    const qb = this.users
      .createQueryBuilder('user')
      .innerJoinAndSelect('user.workerProfile', 'profile')
      .leftJoinAndSelect('profile.skills', 'workerSkill')
      .leftJoinAndSelect('workerSkill.skill', 'skill')
      .leftJoinAndSelect('skill.category', 'category')
      .leftJoinAndSelect('user.state', 'state')
      .leftJoinAndSelect('user.lga', 'lga')
      .leftJoinAndSelect('user.badges', 'badge')
      .where('user.accountType IN (:...types)', { types: [AccountTypeEnum.WORKER, AccountTypeEnum.BOTH] })
      .andWhere('user.status = :active', { active: 'ACTIVE' });
    if (query.search) {
      qb.andWhere(
        '(user.fullName ILIKE :q OR profile.headline ILIKE :q OR profile.bio ILIKE :q OR EXISTS (SELECT 1 FROM worker_skills ws JOIN skills s ON s.id = ws."skillId" WHERE ws."workerId" = profile.id AND s.name ILIKE :q))',
        { q: `%${query.search}%` },
      );
    }
    if (query.skillId) {
      qb.andWhere('EXISTS (SELECT 1 FROM worker_skills ws WHERE ws."workerId" = profile.id AND ws."skillId" = :skillId)', {
        skillId: query.skillId,
      });
    }
    if (query.categoryId) {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM worker_skills ws JOIN skills s ON s.id = ws."skillId" WHERE ws."workerId" = profile.id AND s."categoryId" = :categoryId)',
        { categoryId: query.categoryId },
      );
    }
    if (query.stateId) qb.andWhere('user.stateId = :stateId', { stateId: query.stateId });
    if (query.lgaId) qb.andWhere('user.lgaId = :lgaId', { lgaId: query.lgaId });
    if (query.available === 'true') qb.andWhere('profile.isAvailable = true');
    if (query.acceptingApprentices === 'true') qb.andWhere('profile.acceptsApprentices = true');
    if (query.verified === 'true') {
      qb.andWhere("EXISTS (SELECT 1 FROM verification_badges b WHERE b.\"userId\" = user.id AND b.status = 'VERIFIED')");
    }
    const order: Record<string, [string, 'ASC' | 'DESC']> = {
      rating: ['profile.averageRating', 'DESC'],
      jobs: ['profile.completedJobs', 'DESC'],
      rate_low: ['profile.hourlyRate', 'ASC'],
      newest: ['user.createdAt', 'DESC'],
    };
    const [col, dir] = order[query.sort ?? ''] ?? order.rating;
    // Professional and Business workers appear first (featured placement), then the chosen sort.
    qb.orderBy('profile.featuredUntil', 'DESC', 'NULLS LAST').addOrderBy(col, dir, 'NULLS LAST').addOrderBy('profile.reviewCount', 'DESC');
    const [items, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  savedWorkers(userId: string) {
    return this.savedWorkersRepo.find({
      where: { userId },
      relations: relationsOf(['worker', 'worker.workerProfile', 'worker.state', 'worker.lga']),
      order: { createdAt: 'DESC' },
    });
  }

  async saveWorker(userId: string, workerId: string, note?: string) {
    if (userId === workerId) throw new BadRequestException('You cannot save yourself');
    const worker = await this.users.findOne({ where: { id: workerId } });
    if (!worker || ![AccountTypeEnum.WORKER, AccountTypeEnum.BOTH].includes(worker.accountType)) {
      throw new NotFoundException('Pro not found');
    }
    const existing = await this.savedWorkersRepo.findOne({ where: { userId, workerId } });
    if (existing) {
      if (note !== undefined) existing.note = note;
      return this.savedWorkersRepo.save(existing);
    }
    return this.savedWorkersRepo.save(this.savedWorkersRepo.create({ userId, workerId, note }));
  }

  async unsaveWorker(userId: string, workerId: string) {
    await this.savedWorkersRepo.delete({ userId, workerId });
    return { message: 'Removed from saved pros' };
  }

  async notificationPreferences(userId: string) {
    const user = await this.users.findOne({ where: { id: userId }, select: { id: true, notificationPreferences: true } });
    if (!user) throw new NotFoundException('User not found');
    const prefs = user.notificationPreferences ?? {};
    const defaults = await this.settings.get('notifications.defaults');
    return Object.fromEntries(
      Object.values(NotificationType).map((type) => [type, type === NotificationType.SYSTEM || (prefs[type] ?? defaults?.[type] ?? true) !== false]),
    );
  }

  async updateNotificationPreferences(userId: string, prefs: Record<string, boolean>) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    const valid = new Set<string>(Object.values(NotificationType));
    const next = { ...(user.notificationPreferences ?? {}) };
    for (const [type, on] of Object.entries(prefs ?? {})) {
      if (valid.has(type) && typeof on === 'boolean') next[type] = on;
    }
    // System notices (security, account) cannot be turned off.
    next[NotificationType.SYSTEM] = true;
    user.notificationPreferences = next;
    await this.users.save(user);
    return this.notificationPreferences(userId);
  }
}

function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
