import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Job, JobStatus, User } from '../entities';
import { JobsService } from '../jobs/jobs.service';

@Injectable()
export class MatchingService {
  constructor(
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jobsService: JobsService,
  ) {}

  async workersForJob(jobId: string) {
    const job = await this.jobs.findOne({ where: { id: jobId }, relations: ['skills', 'skills.skill'] });
    if (!job) return [];
    const jobSkillIds = (job.skills || []).map((s: any) => s.skillId);
    const candidates = await this.users
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.workerProfile', 'workerProfile')
      .leftJoinAndSelect('workerProfile.skills', 'workerSkills')
      .leftJoinAndSelect('workerSkills.skill', 'skill')
      .leftJoinAndSelect('user.state', 'state')
      .leftJoinAndSelect('user.lga', 'lga')
      .leftJoinAndSelect('user.community', 'community')
      .where('user.accountType IN (:...types)', { types: ['WORKER', 'BOTH'] })
      .getMany();

    return candidates
      .map((worker) => {
        const workerSkillIds = (worker.workerProfile?.skills || []).map((s: any) => s.skillId);
        const matchingSkills = jobSkillIds.filter((id) => workerSkillIds.includes(id));
        let score = matchingSkills.length * 25;
        if (job.stateId && worker.stateId === job.stateId) score += 30;
        if (job.lgaId && worker.lgaId === job.lgaId) score += 20;
        if (job.communityId && worker.communityId === job.communityId) score += 25;
        if (worker.workerProfile?.isAvailable) score += 10;
        score += Math.round((worker.workerProfile?.averageRating || 0) * 5);
        return { worker, score, matchingSkills };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 20);
  }

  async jobsForWorker(workerId: string, query: any = {}) {
    const worker = await this.users.findOne({
      where: { id: workerId },
      relations: ['workerProfile', 'workerProfile.skills'],
    });
    if (!worker) return { items: [], meta: { total: 0, page: 1, limit: 20, totalPages: 1 } };

    const workerSkillIds = (worker.workerProfile?.skills || []).map((s: any) => s.skillId);
    const qb = this.jobs.createQueryBuilder('job')
      .leftJoinAndSelect('job.client', 'client')
      .leftJoinAndSelect('job.category', 'category')
      .leftJoinAndSelect('job.state', 'state')
      .leftJoinAndSelect('job.lga', 'lga')
      .leftJoinAndSelect('job.community', 'community')
      .leftJoinAndSelect('job.skills', 'jobSkills')
      .leftJoinAndSelect('jobSkills.skill', 'skill')
      .where('job.status = :status', { status: JobStatus.OPEN });

    if (workerSkillIds.length) {
      qb.andWhere('job.id IN (SELECT jobId FROM job_skills WHERE skillId IN (:...skillIds))', {
        skillIds: workerSkillIds,
      });
    }

    const items = await qb.orderBy('job.createdAt', 'DESC').take(query.limit || 20).skip(query.skip || 0).getMany();
    return { items, meta: { total: items.length, page: query.page || 1, limit: query.limit || 20, totalPages: 1 } };
  }

  async suggestedWorkers(limit = 10) {
    return this.users
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.workerProfile', 'workerProfile')
      .leftJoinAndSelect('user.state', 'state')
      .leftJoinAndSelect('user.lga', 'lga')
      .leftJoinAndSelect('user.community', 'community')
      .where('user.accountType IN (:...types)', { types: ['WORKER', 'BOTH'] })
      .andWhere('workerProfile.isAvailable = true')
      .orderBy('workerProfile.averageRating', 'DESC')
      .take(limit)
      .getMany();
  }

  async recommendedJobs(userId: string, limit = 10) {
    const worker = await this.users.findOne({
      where: { id: userId },
      relations: ['workerProfile', 'workerProfile.skills'],
    });
    const skillIds = (worker?.workerProfile?.skills || []).map((s: any) => s.skillId);
    const qb = this.jobs.createQueryBuilder('job')
      .leftJoinAndSelect('job.client', 'client')
      .leftJoinAndSelect('job.category', 'category')
      .leftJoinAndSelect('job.state', 'state')
      .leftJoinAndSelect('job.lga', 'lga')
      .leftJoinAndSelect('job.community', 'community')
      .where('job.status = :status', { status: JobStatus.OPEN });
    if (skillIds.length) {
      qb.andWhere('job.id IN (SELECT jobId FROM job_skills WHERE skillId IN (:...skillIds))', { skillIds });
    }
    return qb.orderBy('job.createdAt', 'DESC').take(limit).getMany();
  }
}
```

Now messages service/module. Rewrite. Need MessageThread, Message. Let's update module.<|end|><|start|>start<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="command">
cd backend && cat > src/messages/messages.module.ts <<'EOF'
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Job, Message, MessageThread, User } from '../entities';
import { MessagesController } from './messages.controller';
import { MessagesService } from './messages.service';
import { MessagesGateway } from './messages.gateway';

@Module({
  imports: [TypeOrmModule.forFeature([MessageThread, Message, User, Job])],
  controllers: [MessagesController],
  providers: [MessagesService, MessagesGateway],
  exports: [MessagesService],
})
export class MessagesModule {}
EOF
echo done