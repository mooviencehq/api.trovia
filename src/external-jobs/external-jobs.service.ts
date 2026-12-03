import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ExternalFeed, ExternalSource, Job, JobStatus, JobVisibility } from '../entities';
import { ImportJobDto } from './dto/external-jobs.dto';

function reference() {
  return `EXT-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 900 + 100)}`;
}

function slugify(value: string) {
  return `${value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')}-${Math.floor(Math.random() * 9000 + 1000)}`;
}

@Injectable()
export class ExternalJobsService {
  constructor(
    @InjectRepository(ExternalFeed) private readonly feeds: Repository<ExternalFeed>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
  ) {}

  list(source?: ExternalSource, stateId?: string, lgaId?: string) {
    return this.listExternalJobs({ source, stateId, lgaId, page: 1, limit: 20 });
  }

  feeds() {
    return this.feedsList();
  }

  toggleFeed(id: string, isActive: boolean) {
    return this.updateFeed(id, { isActive });
  }

  markSynced(source: ExternalSource) {
    return this.syncFeed(source);
  }

  importJobs(adminId: string, source: ExternalSource, jobs: ImportJobDto[]) {
    return Promise.all(jobs.map((dto) => this.importJob({ ...dto, source }, adminId)));
  }

  feedsList() {
    return this.feeds.find({ order: { createdAt: 'DESC' } });
  }

  async feed(id: string) {
    const feed = await this.feeds.findOne({ where: { id } });
    if (!feed) throw new NotFoundException('Feed not found');
    return feed;
  }

  async createFeed(data: any) {
    return this.feeds.save(this.feeds.create(data));
  }

  async updateFeed(id: string, data: any) {
    const feed = await this.feeds.findOne({ where: { id } });
    if (!feed) throw new NotFoundException('Feed not found');
    Object.assign(feed, data);
    await this.feeds.save(feed);
    return feed;
  }

  async deleteFeed(id: string) {
    await this.feeds.delete(id);
    return { message: 'Feed deleted' };
  }

  async importJob(dto: ImportJobDto, clientId: string) {
    const job = await this.jobs.save(
      this.jobs.create({
        reference: reference(),
        slug: slugify(dto.title),
        clientId,
        title: dto.title,
        description: dto.description,
        categoryId: dto.categoryId,
        stateId: dto.stateId,
        lgaId: dto.lgaId,
        communityId: dto.communityId,
        minBudget: dto.minBudget,
        maxBudget: dto.maxBudget,
        externalSource: dto.source as ExternalSource,
        externalId: dto.externalId,
        externalUrl: dto.externalUrl,
        status: JobStatus.OPEN,
        publishedAt: new Date(),
        visibility: JobVisibility.STANDARD,
      }),
    );
    return job;
  }

  async listExternalJobs(query: any) {
    const where: any = { externalSource: (query.source as ExternalSource) || undefined };
    if (!query.source) delete where.externalSource;
    const total = await this.jobs.count({ where });
    const items = await this.jobs.find({
      where,
      relations: ['client', 'category', 'state', 'lga', 'community'] as any,
      order: { createdAt: 'DESC' },
      skip: query.skip || 0,
      take: query.limit || 20,
    });
    return { items, meta: { total, page: query.page || 1, limit: query.limit || 20, totalPages: Math.ceil(total / (query.limit || 20)) || 1 } };
  }

  async syncFeed(id: string) {
    const feed = await this.feeds.findOne({ where: { id } });
    if (!feed) throw new NotFoundException('Feed not found');
    feed.lastSyncedAt = new Date();
    await this.feeds.save(feed);
    return { message: 'Feed sync queued', feed };
  }
}
