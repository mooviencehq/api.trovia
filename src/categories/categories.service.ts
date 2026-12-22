import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Category, CategoryType, Skill } from '../entities';
import {
  CreateCategoryDto,
  CreateSkillDto,
  UpdateCategoryDto,
} from './dto/categories.dto';
import { relationsOf } from '../common/utils/relations';

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category) private readonly categories: Repository<Category>,
    @InjectRepository(Skill) private readonly skillsRepo: Repository<Skill>,
  ) {}

  async list(type?: CategoryType, featured?: boolean, tree = false) {
    const where: any = {};
    if (type) where.type = type;
    if (featured !== undefined) where.isFeatured = featured;
    if (tree) where.parentId = null;
    return this.categories.find({
      where,
      order: { name: 'ASC' },
      relations: relationsOf((tree ? ['children'] : [])),
    });
  }

  async findOne(id: string) {
    const category = await this.categories.findOne({
      where: { id },
      relations: relationsOf(['children', 'skills']),
    });
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }

  async skills(categoryId?: string) {
    const where: any = {};
    if (categoryId) where.categoryId = categoryId;
    return this.skillsRepo.find({
      where,
      order: { name: 'ASC' },
      relations: relationsOf(['category']),
    });
  }

  async create(dto: CreateCategoryDto) {
    return this.categories.save(this.categories.create(dto as any));
  }

  async update(id: string, dto: UpdateCategoryDto) {
    await this.findOne(id);
    await this.categories.update(id, dto as any);
    return this.findOne(id);
  }

  async remove(id: string) {
    await this.findOne(id);
    await this.categories.delete(id);
    return { message: 'Category deleted' };
  }

  async createSkill(dto: CreateSkillDto) {
    return this.skillsRepo.save(this.skillsRepo.create(dto as any));
  }

  async removeSkill(id: string) {
    await this.skillsRepo.delete(id);
    return { message: 'Skill deleted' };
  }
}
