import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Application, ApplicationStatus, Apprenticeship, ApprenticeshipStatus, ClientProfile, Job, JobStatus, NotificationType, Review, User, WorkerProfile } from '../entities';
import { CreateReviewDto } from './dto/reviews.dto';
import { relationsOf } from '../common/utils/relations';
import { NotificationsService } from '../notifications/notifications.service';

const REVIEW_RELATIONS = ['job', 'reviewer', 'reviewee'];

@Injectable()
export class ReviewsService {
  constructor(
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Application) private readonly applications: Repository<Application>,
    @InjectRepository(Apprenticeship) private readonly apprenticeships: Repository<Apprenticeship>,
    private readonly notifications: NotificationsService,
  ) {}

  written(reviewerId: string) {
    return this.reviews.find({ where: { reviewerId }, relations: relationsOf(REVIEW_RELATIONS), order: { createdAt: 'DESC' } });
  }

  received(revieweeId: string) {
    return this.reviews.find({ where: { revieweeId }, relations: relationsOf(REVIEW_RELATIONS), order: { createdAt: 'DESC' } });
  }

  forUser(userId: string) {
    return this.received(userId);
  }

  forJob(jobId: string) {
    return this.reviews.find({ where: { jobId }, relations: relationsOf(REVIEW_RELATIONS), order: { createdAt: 'DESC' } });
  }

  /**
   * After a completed job the client reviews each hired worker and each hired worker reviews the
   * client. Nobody else can review, and each pair gets one review per job.
   */
  async create(reviewerId: string, dto: CreateReviewDto) {
    if (dto.apprenticeshipId) {
      const ap = await this.apprenticeships.findOne({ where: { id: dto.apprenticeshipId } });
      if (!ap) throw new NotFoundException('Apprenticeship not found');
      if (ap.status !== ApprenticeshipStatus.COMPLETED) throw new BadRequestException('Reviews can only be left after completion');
      if (reviewerId !== ap.artisanId && reviewerId !== ap.apprenticeId) throw new ForbiddenException('Not your apprenticeship');
      const revieweeId = reviewerId === ap.artisanId ? ap.apprenticeId : ap.artisanId;
      const existing = await this.reviews.findOne({ where: { apprenticeshipId: ap.id, reviewerId, revieweeId } });
      if (existing) throw new BadRequestException('You already reviewed this apprenticeship');
      const review = await this.reviews.save(
        this.reviews.create({ apprenticeshipId: ap.id, reviewerId, revieweeId, rating: dto.rating, comment: dto.comment, photos: dto.photos }),
      );
      const reviewer = await this.users.findOne({ where: { id: reviewerId } });
      await this.notifications.create(revieweeId, {
        type: NotificationType.REVIEW,
        title: `New ${dto.rating}-star review`,
        body: `${reviewer?.fullName ?? 'Someone'} reviewed you for your apprenticeship.`,
        data: { apprenticeshipId: ap.id, reviewId: review.id },
      });
      return this.reviews.findOne({ where: { id: review.id }, relations: relationsOf(REVIEW_RELATIONS) });
    }
    if (!dto.jobId) throw new BadRequestException('Choose the job you are reviewing');
    const job = await this.jobs.findOne({ where: { id: dto.jobId } });
    if (!job) throw new NotFoundException('Job not found');
    if (job.status !== JobStatus.COMPLETED) throw new BadRequestException('Reviews can only be left for completed jobs');

    const hired = (await this.applications.find({ where: { jobId: job.id, status: ApplicationStatus.ACCEPTED } })).map((a) => a.workerId);
    let revieweeId: string;
    if (reviewerId === job.clientId) {
      revieweeId = dto.revieweeId || (hired.length === 1 ? hired[0] : '');
      if (!revieweeId) throw new BadRequestException('Choose which worker you are reviewing');
      if (!hired.includes(revieweeId)) throw new BadRequestException('You can only review workers you hired for this job');
    } else if (hired.includes(reviewerId)) {
      revieweeId = job.clientId;
    } else {
      throw new ForbiddenException('Only the client and the hired workers can review this job');
    }

    const existing = await this.reviews.findOne({ where: { jobId: job.id, reviewerId, revieweeId } });
    if (existing) throw new BadRequestException('You already reviewed this job');

    const review = await this.reviews.save(
      this.reviews.create({ jobId: job.id, reviewerId, revieweeId, rating: dto.rating, comment: dto.comment, photos: dto.photos }),
    );
    await this.recalculate(revieweeId);
    const reviewer = await this.users.findOne({ where: { id: reviewerId } });
    await this.notifications.create(revieweeId, {
      type: NotificationType.REVIEW,
      title: `New ${dto.rating}-star review`,
      body: `${reviewer?.fullName ?? 'Someone'} reviewed you for ${job.title}.`,
      data: { jobId: job.id, reviewId: review.id },
    });
    return this.reviews.findOne({ where: { id: review.id }, relations: relationsOf(REVIEW_RELATIONS) });
  }

  /** Worker and client ratings are kept apart: as a worker you are rated by your clients, and vice versa. */
  private async recalculate(userId: string) {
    const aggregate = async (asWorker: boolean) => {
      const row = await this.reviews
        .createQueryBuilder('r')
        .innerJoin('r.job', 'job')
        .select('AVG(r.rating)', 'avg')
        .addSelect('COUNT(r.id)', 'count')
        .where('r.revieweeId = :userId', { userId })
        .andWhere(asWorker ? 'job.clientId = r.reviewerId' : 'job.clientId = r.revieweeId')
        .getRawOne();
      return { averageRating: Math.round(Number(row?.avg ?? 0) * 100) / 100, reviewCount: Number(row?.count ?? 0) };
    };
    await this.users.manager.update(WorkerProfile, { userId }, await aggregate(true));
    await this.users.manager.update(ClientProfile, { userId }, await aggregate(false));
  }

  async remove(reviewerId: string, id: string) {
    const review = await this.reviews.findOne({ where: { id } });
    if (!review || review.reviewerId !== reviewerId) throw new ForbiddenException('Not your review');
    await this.reviews.delete(id);
    await this.recalculate(review.revieweeId);
    return { message: 'Review deleted' };
  }

  /** Admin: every review, newest first, with optional rating filter and text search. */
  async adminList(query: { page?: number; limit?: number; rating?: number; search?: string }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const qb = this.reviews
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.job', 'job')
      .leftJoinAndSelect('r.reviewer', 'reviewer')
      .leftJoinAndSelect('r.reviewee', 'reviewee');
    if (query.rating) qb.andWhere('r.rating = :rating', { rating: Number(query.rating) });
    if (query.search) {
      qb.andWhere('(r.comment ILIKE :q OR reviewer.fullName ILIKE :q OR reviewee.fullName ILIKE :q OR job.title ILIKE :q)', { q: `%${query.search}%` });
    }
    const [items, total] = await qb.orderBy('r.createdAt', 'DESC').skip((page - 1) * limit).take(limit).getManyAndCount();
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  /** Admin moderation: removes a review and fixes the reviewee's rating. */
  async adminRemove(id: string) {
    const review = await this.reviews.findOne({ where: { id } });
    if (!review) throw new NotFoundException('Review not found');
    await this.reviews.delete(id);
    await this.recalculate(review.revieweeId);
    return { message: 'Review removed' };
  }

  async summary(userId: string) {
    const row = await this.reviews
      .createQueryBuilder('r')
      .select('AVG(r.rating)', 'averageRating')
      .addSelect('COUNT(r.id)', 'reviewCount')
      .where('r.revieweeId = :userId', { userId })
      .getRawOne();
    return { averageRating: Number(row?.averageRating ?? 0), reviewCount: Number(row?.reviewCount ?? 0) };
  }
}
