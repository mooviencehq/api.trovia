import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BusinessPage, User } from '../entities';
import { CreateBusinessPageDto, UpdateBusinessPageDto } from './dto/business-page.dto';

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

@Injectable()
export class BusinessPagesService {
  constructor(
    @InjectRepository(BusinessPage) private readonly pages: Repository<BusinessPage>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async listMine(userId: string) {
    return this.pages.find({ where: { userId }, order: { updatedAt: 'DESC' } });
  }

  async getMine(id: string, userId: string) {
    const p = await this.pages.findOne({ where: { id, userId } });
    if (!p) throw new NotFoundException('Page not found');
    return p;
  }

  async getBySlug(slug: string) {
    const p = await this.pages.findOne({ where: { slug, isPublished: true } });
    if (!p) throw new NotFoundException('Page not found');
    return p;
  }

  async create(userId: string, dto: CreateBusinessPageDto) {
    let slug = dto.slug ? slugify(dto.slug) : slugify(dto.title);
    if (!slug) slug = `page-${Date.now()}`;
    // ensure unique
    let candidate = slug;
    let i = 1;
    while (await this.pages.findOne({ where: { slug: candidate } })) {
      candidate = `${slug}-${i++}`;
    }
    const p = this.pages.create({ userId, ...dto, slug: candidate } as any);
    return this.pages.save(p);
  }

  async update(id: string, userId: string, dto: UpdateBusinessPageDto) {
    const p = await this.getMine(id, userId);
    if (dto.slug && dto.slug !== p.slug) {
      const newSlug = slugify(dto.slug);
      if (await this.pages.findOne({ where: { slug: newSlug } })) throw new ConflictException('Slug already in use');
      p.slug = newSlug;
    }
    Object.assign(p, {
      title: dto.title ?? p.title,
      tagline: dto.tagline ?? p.tagline,
      about: dto.about ?? p.about,
      logoUrl: dto.logoUrl ?? p.logoUrl,
      coverUrl: dto.coverUrl ?? p.coverUrl,
      services: dto.services ?? p.services,
      gallery: dto.gallery ?? p.gallery,
      contact: dto.contact ?? p.contact,
      accentColor: dto.accentColor ?? p.accentColor,
      layout: dto.layout ?? p.layout,
      isPublished: dto.isPublished ?? p.isPublished,
    });
    return this.pages.save(p);
  }

  async remove(id: string, userId: string) {
    await this.getMine(id, userId);
    await this.pages.delete({ id, userId });
    return { message: 'Deleted' };
  }
}