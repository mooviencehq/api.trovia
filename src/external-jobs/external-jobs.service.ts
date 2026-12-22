import { BadGatewayException, BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { SettingsService } from '../settings/settings.service';
import { CITY_STATE, parseFeed } from './feed-parser';
import { AccountType, AuditLog, Category, ExternalFeed, ExternalSource, Job, JobStatus, JobVisibility, Lga, State, User } from '../entities';
import { ImportJobDto } from './dto/external-jobs.dto';
import { relationsOf } from '../common/utils/relations';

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
export class ExternalJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('ExternalFeeds');
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    @InjectRepository(ExternalFeed) private readonly feedsRepo: Repository<ExternalFeed>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    private readonly settings: SettingsService,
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

  importJobs(adminId: string, source: ExternalSource, jobs: ImportJobDto[]) {
    return Promise.all(jobs.map((dto) => this.importJob({ ...dto, source }, adminId)));
  }

  /** Feeds for the admin screens; API keys are reported as set or not, never returned. */
  async feedsList() {
    const feeds = await this.feedsRepo.find({ order: { createdAt: 'DESC' } });
    return feeds.map(({ apiKey, ...f }) => ({ ...f, hasApiKey: !!apiKey }));
  }

  async feed(id: string) {
    const feed = await this.feedsRepo.findOne({ where: { id } });
    if (!feed) throw new NotFoundException('Feed not found');
    return feed;
  }

  async createFeed(data: any) {
    const { apiKey, ...saved } = (await this.feedsRepo.save(this.feedsRepo.create(data))) as any;
    return { ...saved, hasApiKey: !!apiKey };
  }

  async updateFeed(id: string, data: any) {
    const feed = await this.feedsRepo.findOne({ where: { id } });
    if (!feed) throw new NotFoundException('Feed not found');
    Object.assign(feed, data);
    await this.feedsRepo.save(feed);
    const { apiKey, ...rest } = feed as any;
    return { ...rest, hasApiKey: !!apiKey };
  }

  async deleteFeed(id: string) {
    await this.feedsRepo.delete(id);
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

  /** Open jobs imported from outside sources, optionally narrowed to one source or place. */
  async listExternalJobs(query: any) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const where: any = {
      externalSource: query.source ? (query.source as ExternalSource) : Not(IsNull()),
      status: JobStatus.OPEN,
    };
    if (query.stateId) where.stateId = query.stateId;
    if (query.lgaId) where.lgaId = query.lgaId;
    const [items, total] = await this.jobs.findAndCount({
      where,
      relations: relationsOf(['category', 'state', 'lga', 'community']),
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  /** Checks every few minutes for active feeds that are due, based on integrations.autoSyncHours. */
  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => this.syncDueFeeds().catch((err) => this.logger.warn(`Auto-sync failed: ${err.message}`)), 15 * 60 * 1000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async syncDueFeeds() {
    const hours = (await this.settings.get('integrations.autoSyncHours')) || 24;
    const due = await this.feedsRepo.find({ where: { isActive: true } });
    for (const feed of due) {
      if (!feed.baseUrl) continue;
      if (feed.lastSyncedAt && Date.now() - feed.lastSyncedAt.getTime() < hours * 3_600_000) continue;
      await this.syncFeed(feed.id).catch(() => undefined);
    }
  }

  /**
   * Pulls the feed's listings and imports new ones as open jobs linking back to the source.
   * Listings already imported (same source and id) are skipped. Every run is written to the audit log.
   */
  async syncFeed(id: string, actorId?: string) {
    const feed = await this.feedsRepo.findOne({ where: { id } });
    if (!feed) throw new NotFoundException('Feed not found');
    if (!feed.baseUrl) throw new BadRequestException('Add the feed URL first');

    const started = Date.now();
    let imported = 0;
    let duplicates = 0;
    let skipped = 0;
    try {
      const res = await fetch(feed.baseUrl, {
        headers: { 'User-Agent': 'TroviaFeedBot/1.0', Accept: 'application/rss+xml, application/atom+xml, application/json, text/xml;q=0.9, */*;q=0.5', ...(feed.apiKey ? { Authorization: `Bearer ${feed.apiKey}` } : {}) },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`The feed answered ${res.status} ${res.statusText}`);
      const items = parseFeed(await res.text(), res.headers.get('content-type') || '').slice(0, 100);
      if (!items.length) throw new Error('No listings were found at that URL. Check it is an RSS, Atom or JSON feed.');

      const owner = actorId || (await this.systemOwner());
      const [categories, states] = await Promise.all([
        this.jobs.manager.find(Category, { where: { parentId: IsNull() } }),
        this.jobs.manager.find(State),
      ]);
      const existing = new Set(
        (await this.jobs.find({ where: { externalSource: feed.source, externalId: In(items.map((i) => i.id.slice(0, 250))) }, select: { externalId: true } })).map((j) => j.externalId),
      );

      for (const item of items) {
        const externalId = item.id.slice(0, 250);
        if (existing.has(externalId)) { duplicates++; continue; }
        const text = `${item.title} ${item.description}`.toLowerCase();
        const state = this.findState(text, states);
        if (!state) { skipped++; continue; }
        const lgas = await this.jobs.manager.find(Lga, { where: { stateId: state.id } as any });
        const lga = lgas.find((l) => text.includes(l.name.toLowerCase())) || null;
        await this.jobs.save(this.jobs.create({
          reference: reference(),
          slug: slugify(item.title),
          clientId: owner,
          title: item.title.slice(0, 200),
          description: (item.description || item.title).slice(0, 5000),
          categoryId: this.findCategory(text, categories),
          stateId: state.id,
          lgaId: lga?.id,
          externalSource: feed.source,
          externalId,
          externalUrl: item.url,
          status: JobStatus.OPEN,
          publishedAt: item.publishedAt || new Date(),
          visibility: JobVisibility.STANDARD,
        }) as any);
        imported++;
      }
      feed.lastSyncedAt = new Date();
      await this.feedsRepo.save(feed);
      const summary = { imported, duplicates, skippedNoLocation: skipped, found: items.length, ms: Date.now() - started };
      await this.log(actorId, 'FEED_SYNCED', feed.id, { feed: feed.name, source: feed.source, ...summary });
      return { message: `Imported ${imported} new job${imported === 1 ? '' : 's'}`, ...summary, feedId: feed.id };
    } catch (err: any) {
      await this.log(actorId, 'FEED_SYNC_FAILED', feed.id, { feed: feed.name, source: feed.source, error: err?.message, ms: Date.now() - started });
      throw new BadGatewayException(`Sync failed: ${err?.message || 'unknown error'}`);
    }
  }

  private findState(text: string, states: State[]) {
    for (const [city, stateName] of Object.entries(CITY_STATE)) {
      if (new RegExp(`\\b${city.replace(/[-]/g, '[- ]')}\\b`).test(text)) {
        const st = states.find((x) => x.name.toLowerCase() === stateName.toLowerCase());
        if (st) return st;
      }
    }
    return states.find((st) => new RegExp(`\\b${st.name.toLowerCase().replace(/ state$/, '')}\\b`).test(text)) || null;
  }

  private findCategory(text: string, categories: Category[]) {
    const words = (c: Category) => [c.name, c.slug.replace(/-/g, ' '), ...(c.name.split(/[^a-z]+/i))].map((w) => w.toLowerCase()).filter((w) => w.length > 3 && w !== 'services' && w !== 'and');
    const hit = categories.find((c) => words(c).some((w) => text.includes(w)));
    return (hit || categories.find((c) => c.slug === 'business-services') || categories[0])?.id;
  }

  /** Imported jobs are owned by the first admin account. */
  private async systemOwner() {
    const admin = await this.jobs.manager.findOne(User, { where: { accountType: AccountType.ADMIN }, order: { createdAt: 'ASC' } });
    if (!admin) throw new Error('Create an admin account before syncing feeds');
    return admin.id;
  }

  private log(actorId: string | undefined, action: string, entityId: string, metadata: unknown) {
    return this.jobs.manager.save(AuditLog, this.jobs.manager.create(AuditLog, { actorId, action, entity: 'ExternalFeed', entityId, metadata } as any));
  }
}
