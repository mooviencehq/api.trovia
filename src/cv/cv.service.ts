import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CvTemplate, Resume } from '../entities';
import { CreateCvTemplateDto, CreateResumeDto, UpdateCvTemplateDto, UpdateResumeDto } from './dto/cv.dto';
import { relationsOf } from '../common/utils/relations';

@Injectable()
export class CvService {
  constructor(
    @InjectRepository(Resume) private readonly resumes: Repository<Resume>,
    @InjectRepository(CvTemplate) private readonly templates: Repository<CvTemplate>,
  ) {}

  // Templates (public read, admin write)
  async listTemplates(activeOnly = true) {
    const where: any = {};
    if (activeOnly) where.isActive = true;
    return this.templates.find({ where, order: { name: 'ASC' } });
  }

  async getTemplate(idOrSlug: string) {
    const t = await this.templates.findOne({ where: [{ id: idOrSlug }, { slug: idOrSlug }] });
    if (!t) throw new NotFoundException('Template not found');
    return t;
  }

  async createTemplate(dto: CreateCvTemplateDto) {
    return this.templates.save(this.templates.create(dto as any));
  }

  async updateTemplate(id: string, dto: UpdateCvTemplateDto) {
    await this.getTemplate(id);
    await this.templates.update(id, dto as any);
    return this.getTemplate(id);
  }

  async deleteTemplate(id: string) {
    await this.getTemplate(id);
    await this.templates.delete(id);
    return { message: 'Template deleted' };
  }

  // Resumes (per user)
  async listResumes(userId: string) {
    return this.resumes.find({ where: { userId }, order: { updatedAt: 'DESC' }, relations: relationsOf(['template']) });
  }

  async getResume(id: string, userId: string) {
    const r = await this.resumes.findOne({ where: { id, userId }, relations: relationsOf(['template']) });
    if (!r) throw new NotFoundException('Resume not found');
    return r;
  }

  async createResume(userId: string, dto: CreateResumeDto) {
    const r = this.resumes.create({ userId, title: dto.title, templateId: dto.templateId, data: dto.data || {} } as any);
    return this.resumes.save(r);
  }

  async updateResume(id: string, userId: string, dto: UpdateResumeDto) {
    await this.getResume(id, userId);
    await this.resumes.update({ id, userId }, dto as any);
    return this.getResume(id, userId);
  }

  async deleteResume(id: string, userId: string) {
    await this.getResume(id, userId);
    await this.resumes.delete({ id, userId });
    return { message: 'Resume deleted' };
  }
}
