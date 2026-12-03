import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Category, CategoryType, Skill } from '../entities';
import {
  CreateCategoryDto,
  CreateSkillDto,
  UpdateCategoryDto,
} from './dto/categories.dto';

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
      relations: tree ? ['children'] : [],
    });
  }

  async findOne(id: string) {
    const category = await this.categories.findOne({
      where: { id },
      relations: ['children', 'skills'],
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
      relations: ['category'],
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
```

Need CategoryType import from entities (exported). Good. DTO uses CategoryType from @prisma/client currently. Need update DTOs to use enums from entities. Let's update dto files imports. Categories DTO imports `CategoryType` from @prisma/client. Change to '../entities' or '../entities/enums'. We'll sed.<|end|><|start|>start<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="command">
cd backend && sed -i "s/from '@prisma\/client'/from '..\/entities'/g" src/categories/dto/categories.dto.ts src/locations/dto/locations.dto.ts src/jobs/dto/jobs.dto.ts src/applications/dto/applications.dto.ts src/reviews/dto/reviews.dto.ts src/trust/dto/trust.dto.ts src/payments/dto/payments.dto.ts src/external-jobs/dto/external-jobs.dto.ts src/admin/dto/admin.dto.ts src/users/dto/users.dto.ts src/auth/dto/auth.dto.ts
grep -R "from '@prisma/client'" src --include=*.ts | head