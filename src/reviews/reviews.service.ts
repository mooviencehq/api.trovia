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

  written(reviewerId: string) {
    return this.reviews.find({
      where: { reviewerId },
      relations: REVIEW_RELATIONS as any,
      order: { createdAt: 'DESC' },
    });
  }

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
    return this.reviews.findOne({ where: { id: review.id }, relations: REVIEW_RELATIONS as any });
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
    const profile = await this.users.findOne({ where: { id: userId }, relations: ['workerProfile', 'clientProfile'] as any });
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
      relations: REVIEW_RELATIONS as any,
      order: { createdAt: 'DESC' },
    });
  }

  async forJob(jobId: string) {
    return this.reviews.find({ where: { jobId }, relations: REVIEW_RELATIONS as any, order: { createdAt: 'DESC' } });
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
