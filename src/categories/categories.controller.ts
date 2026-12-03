import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AccountType, CategoryType } from '@prisma/client';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CategoriesService } from './categories.service';
import {
  CreateCategoryDto,
  CreateSkillDto,
  UpdateCategoryDto,
} from './dto/categories.dto';

@ApiTags('Categories')
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Public()
  @Get()
  @ApiQuery({ name: 'type', enum: CategoryType, required: false })
  @ApiQuery({ name: 'featured', type: Boolean, required: false })
  @ApiQuery({ name: 'tree', type: Boolean, required: false })
  @ApiOperation({ summary: 'List job categories (optionally as a tree)' })
  list(
    @Query('type') type?: CategoryType,
    @Query('featured') featured?: string,
    @Query('tree') tree?: string,
  ) {
    return this.categories.list(
      type,
      featured === undefined ? undefined : featured === 'true',
      tree === 'true',
    );
  }

  @Public()
  @Get('skills')
  @ApiQuery({ name: 'categoryId', required: false })
  @ApiOperation({ summary: 'List skills' })
  skills(@Query('categoryId') categoryId?: string) {
    return this.categories.skills(categoryId);
  }

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'Get a category with children and skills' })
  findOne(@Param('id') id: string) {
    return this.categories.findOne(id);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post()
  @ApiOperation({ summary: 'Admin: create a category' })
  create(@Body() dto: CreateCategoryDto) {
    return this.categories.create(dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Patch(':id')
  @ApiOperation({ summary: 'Admin: update a category' })
  update(@Param('id') id: string, @Body() dto: UpdateCategoryDto) {
    return this.categories.update(id, dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Delete(':id')
  @ApiOperation({ summary: 'Admin: delete a category' })
  remove(@Param('id') id: string) {
    return this.categories.remove(id);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post('skills')
  @ApiOperation({ summary: 'Admin: create a skill' })
  createSkill(@Body() dto: CreateSkillDto) {
    return this.categories.createSkill(dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Delete('skills/:id')
  @ApiOperation({ summary: 'Admin: delete a skill' })
  removeSkill(@Param('id') id: string) {
    return this.categories.removeSkill(id);
  }
}
