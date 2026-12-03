import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { AccountType } from '../entities';
import {
  ClientProfile,
  PortfolioItem,
  SavedJob,
  SavedSearch,
  Skill,
  User,
  Wallet,
  WorkerProfile,
  WorkerSkill,
} from '../entities';
import {
  AddSkillDto,
  CreateSavedSearchDto,
  PortfolioItemDto,
  UpdateClientProfileDto,
  UpdateUserDto,
  UpdateWorkerProfileDto,
} from './dto/users.dto';

const USER_RELATIONS = [
  'workerProfile',
  'workerProfile.skills',
  'workerProfile.skills.skill',
  'workerProfile.skills.skill.category',
  'workerProfile.portfolio',
  'clientProfile',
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
    @InjectRepository(PortfolioItem) private readonly portfolio: Repository<PortfolioItem>,
    @InjectRepository(SavedJob) private readonly savedJobsRepo: Repository<SavedJob>,
    @InjectRepository(SavedSearch) private readonly savedSearchesRepo: Repository<SavedSearch>,
    @InjectRepository(Wallet) private readonly wallets: Repository<Wallet>,
  ) {}

  async me(userId: string) {
    const user = await this.users.findOne({ where: { id: userId }, relations: USER_RELATIONS });
    if (!user) throw new NotFoundException('User not found');
    const { passwordHash, twoFactorSecret, ...safe } = user as any;
    return safe;
  }

  async findPublicProfile(id: string) {
    const user = await this.users.findOne({
      where: { id },
      relations: [
        'workerProfile',
        'workerProfile.skills',
        'workerProfile.skills.skill',
        'workerProfile.portfolio',
        'clientProfile',
        'badges',
        'state',
        'lga',
        'community',
        'reviewsReceived',
        'reviewsReceived.reviewer',
      ],
    });
    if (!user) throw new NotFoundException('User not found');
    const { passwordHash, twoFactorSecret, ...safe } = user as any;
    return safe;
  }

  async updateMe(userId: string, dto: UpdateUserDto) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    Object.assign(user, {
      fullName: dto.fullName ?? user.fullName,
      email: dto.email?.toLowerCase() ?? user.email,
      phone: dto.phone ?? user.phone,
      avatarUrl: dto.avatarUrl ?? user.avatarUrl,
      accountType: dto.accountType ?? user.accountType,
    });
    await this.users.save(user);
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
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
      relations: ['skills', 'skills.skill', 'portfolio'],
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

  async addSkill(userId: string, dto: AddSkillDto) {
    const worker = await this.ensureWorker(userId);
    const skill = await this.skills.findOne({ where: { id: dto.skillId } });
    if (!skill) throw new NotFoundException('Skill not found');
    const existing = await this.workerSkills.findOne({
      where: { workerId: worker.id, skillId: dto.skillId },
    });
    if (existing) {
      existing.level = dto.level;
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
      relations: ['job', 'job.category', 'job.state', 'job.lga', 'job.community', 'job.client'],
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
      relations: ['job', 'job.category', 'job.state', 'job.lga', 'job.community'],
    }) as any;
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

  async dashboardStats(userId: string) {
    const [applications, activeJobs, completedJobs, wallet, unreadNotifications] =
      await Promise.all([
        this.users.manager.count(Application, { where: { workerId: userId } }),
        this.users.manager.count(Job, { where: { clientId: userId, status: 'IN_PROGRESS' } }),
        this.users.manager.count(Job, {
          where: [
            { clientId: userId, status: 'COMPLETED' },
          ],
        }),
        this.wallets.findOne({ where: { userId } }),
        this.users.manager.count(Notification, { where: { userId, readAt: null } }),
      ]);

    const workerProfile = await this.workerProfiles.findOne({
      where: { userId },
      select: ['averageRating', 'reviewCount', 'completedJobs'],
    });

    return {
      applications,
      activeJobs,
      completedJobs,
      balance: wallet?.balance ?? 0,
      availableBalance: wallet?.availableBalance ?? 0,
      unreadNotifications,
      rating: workerProfile?.averageRating ?? 0,
      reviewCount: workerProfile?.reviewCount ?? 0,
      completedByWorker: workerProfile?.completedJobs ?? 0,
    };
  }

  async updateLocation(
    userId: string,
    dto: {
      stateId: string;
      lgaId: string;
      wardId?: string;
      communityId?: string;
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
    user.wardId = dto.wardId;
    user.communityId = dto.communityId;
    user.latitude = dto.latitude ?? user.latitude;
    user.longitude = dto.longitude ?? user.longitude;
    user.locationVerified = Boolean(dto.communityId);
    user.locationVerifiedAt = dto.communityId ? new Date() : user.locationVerifiedAt;
    user.lastLocationCheckAt = new Date();
    await this.users.save(user);
    return {
      id: user.id,
      stateId: user.stateId,
      lgaId: user.lgaId,
      wardId: user.wardId,
      communityId: user.communityId,
      locationVerified: user.locationVerified,
      locationVerifiedAt: user.locationVerifiedAt,
    };
  }
}
```

Need import entities Application, Job, Notification. Add. Also `RecentlyViewed` import. Let's update imports.<|end|><|start|>start<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="command">
cd backend && python3 - <<'PY'
p='src/users/users.service.ts'
s=open(p).read()
s=s.replace("import { AccountType } from '../entities';","import { AccountType, Application, Job, Notification, RecentlyViewed } from '../entities';")
s=s.replace("import { InjectRepository } from '@nestjs/typeorm';","import { InjectRepository } from '@nestjs/typeorm';\nimport { In } from 'typeorm';")
open(p,'w').write(s)
print("done")
PY