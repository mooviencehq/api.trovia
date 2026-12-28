import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Invoice, InvoiceTemplate } from '../entities';
import { CreateInvoiceDto, CreateInvoiceTemplateDto, UpdateInvoiceDto, UpdateInvoiceTemplateDto } from './dto/invoice.dto';
import { relationsOf } from '../common/utils/relations';

@Injectable()
export class InvoicesService {
  constructor(
    @InjectRepository(Invoice) private readonly invoices: Repository<Invoice>,
    @InjectRepository(InvoiceTemplate) private readonly templates: Repository<InvoiceTemplate>,
  ) {}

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

  async createTemplate(dto: CreateInvoiceTemplateDto) {
    return this.templates.save(this.templates.create(dto as any));
  }

  async updateTemplate(id: string, dto: UpdateInvoiceTemplateDto) {
    await this.getTemplate(id);
    await this.templates.update(id, dto as any);
    return this.getTemplate(id);
  }

  async deleteTemplate(id: string) {
    await this.getTemplate(id);
    await this.templates.delete(id);
    return { message: 'Template deleted' };
  }

  async listInvoices(userId: string) {
    return this.invoices.find({ where: { userId }, order: { updatedAt: 'DESC' }, relations: relationsOf(['template']) });
  }

  async getInvoice(id: string, userId: string) {
    const r = await this.invoices.findOne({ where: { id, userId }, relations: relationsOf(['template']) });
    if (!r) throw new NotFoundException('Invoice not found');
    return r;
  }

  async createInvoice(userId: string, dto: CreateInvoiceDto) {
    const r = this.invoices.create({ userId, title: dto.title, templateId: dto.templateId, data: dto.data || {} } as any);
    return this.invoices.save(r);
  }

  async updateInvoice(id: string, userId: string, dto: UpdateInvoiceDto) {
    await this.getInvoice(id, userId);
    await this.invoices.update({ id, userId }, dto as any);
    return this.getInvoice(id, userId);
  }

  async deleteInvoice(id: string, userId: string) {
    await this.getInvoice(id, userId);
    await this.invoices.delete({ id, userId });
    return { message: 'Invoice deleted' };
  }
}