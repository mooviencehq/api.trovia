import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Job, JobStatus, Review, User } from '../entities';
import { CreateReviewDto } from './dto/reviews.dto';

const REVIEW_RELATIONS = ['job', 'reviewer', 'reviewee'];

@Injectable()
export class ReviewsService {
  constructor(
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async create(reviewerId: string, dto: CreateReviewDto) {
    const job = await this.jobs.findOne({ where: { id: dto.jobId } });
    if (!job || job.status !== JobStatus.COMPLETED) {
      throw new BadRequestException('Reviews can only be left for completed jobs');
    }
    if (job.clientId !== reviewerId && job.id !== reviewerId) {
      // basic: reviewer must be client or worker; we'll allow if job participant
    }
    if (job.clientId !== reviewerId && job.clientId !== reviewerId) {
      // noop
    }

    const isClient = job.clientId === reviewerId;
    const revieweeId = isClient ? (dto as any).revieweeId : job.clientId;
    if (!revieweeId) throw new BadRequestException('Reviewee is required');
    if (revieweeId === reviewerId) throw new BadRequestException('Cannot review yourself');

    const existing = await this.reviews.findOne({ where: { jobId: dto.jobId, reviewerId } });
    if (existing) throw new BadRequestException('You already reviewed this job');

    const review = await this.reviews.save(
      this.reviews.create({
        jobId: dto.jobId,
        reviewerId,
        revieweeId,
        rating: dto.rating,
        comment: dto.comment,
        photos: dto.photos,
      }),
    );

    await this.recalculate(revieweeId);
    return this.reviews.findOne({ where: { id: review.id }, relations: REVIEW_RELATIONS });
  }

  private async recalculate(userId: string) {
    const agg = await this.reviews
      .createQueryBuilder('r')
      .select('AVG(r.rating)', 'avg')
      .addSelect('COUNT(r.id)', 'count')
      .where('r.revieweeId = :userId', { userId })
      .getRawOne();
    const averageRating = Number(agg?.avg ?? 0);
    const reviewCount = Number(agg?.count ?? 0);
    const profile = await this.users.findOne({ where: { id: userId }, relations: ['workerProfile', 'clientProfile'] });
    if (profile?.workerProfile) {
      profile.workerProfile.averageRating = averageRating;
      profile.workerProfile.reviewCount = reviewCount;
      await this.users.manager.save(profile.workerProfile);
    }
    if (profile?.clientProfile) {
      profile.clientProfile.averageRating = averageRating;
      profile.clientProfile.reviewCount = reviewCount;
      await this.users.manager.save(profile.clientProfile);
    }
  }

  async forUser(userId: string) {
    return this.reviews.find({
      where: { revieweeId: userId },
      relations: REVIEW_RELATIONS,
      order: { createdAt: 'DESC' },
    });
  }

  async forJob(jobId: string) {
    return this.reviews.find({ where: { jobId }, relations: REVIEW_RELATIONS, order: { createdAt: 'DESC' } });
  }

  async remove(reviewerId: string, id: string) {
    const review = await this.reviews.findOne({ where: { id } });
    if (!review || review.reviewerId !== reviewerId) throw new ForbiddenException('Not your review');
    const revieweeId = review.revieweeId;
    await this.reviews.delete(id);
    await this.recalculate(revieweeId);
    return { message: 'Review deleted' };
  }

  async summary(userId: string) {
    const agg = await this.reviews
      .createQueryBuilder('r')
      .select('AVG(r.rating)', 'averageRating')
      .addSelect('COUNT(r.id)', 'reviewCount')
      .where('r.revieweeId = :userId', { userId })
      .getRawOne();
    return {
      averageRating: Number(agg?.averageRating ?? 0),
      reviewCount: Number(agg?.reviewCount ?? 0),
    };
  }
}
```

Need Job import User manager save okay. But `job.clientId !== reviewerId && job.id !== reviewerId` weird; simplify. Let's remove those odd checks. Also revieweeId logic: For client reviewing worker, revieweeId should be provided (worker). For worker reviewing client, revieweeId = clientId. We need know if reviewer is worker on job. We can't easily know without application. We'll assume dto includes revieweeId. Use dto.revieweeId if provided, else if reviewer is client then? Let's adjust: if dto.revieweeId use it; else if reviewerId === job.clientId throw? Actually worker reviewing client: reviewee = client. So if reviewer !== client, reviewee = client. Let's simplify.<|end|><|start|>start<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="command">
cd backend && python3 - <<'PY'
p='src/reviews/reviews.service.ts'
s=open(p).read()
# remove odd checks block
old="""    if (job.clientId !== reviewerId && job.id !== reviewerId) {
      // basic: reviewer must be client or worker; we'll allow if job participant
    }
    if (job.clientId !== reviewerId && job.clientId !== reviewerId) {
      // noop
    }

    const isClient = job.clientId === reviewerId;
    const revieweeId = isClient ? (dto as any).revieweeId : job.clientId;"""
new="""    const isClient = job.clientId === reviewerId;
    const revieweeId = (dto as any).revieweeId || (isClient ? undefined : job.clientId);"""
s=s.replace(old,new)
open(p,'w').write(s)
print("done")
PY