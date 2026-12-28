import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccountType } from '../entities';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { BusinessPagesService } from './business-pages.service';
import { CreateBusinessPageDto, UpdateBusinessPageDto } from './dto/business-page.dto';

@ApiTags('BusinessPages')
@Controller('business-pages')
export class BusinessPagesController {
  constructor(private readonly pages: BusinessPagesService) {}

  @ApiBearerAuth('access-token')
  @Get('mine')
  @ApiOperation({ summary: 'List my business pages' })
  mine(@CurrentUser('id') userId: string) {
    return this.pages.listMine(userId);
  }

  @ApiBearerAuth('access-token')
  @Get('mine/:id')
  @ApiOperation({ summary: 'Get one of my business pages' })
  getMine(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.pages.getMine(id, userId);
  }

  @Public()
  @Get('p/:slug')
  @ApiOperation({ summary: 'Public business page by slug' })
  publicPage(@Param('slug') slug: string) {
    return this.pages.getBySlug(slug);
  }

  @ApiBearerAuth('access-token')
  @Post()
  @ApiOperation({ summary: 'Create a business page' })
  create(@CurrentUser('id') userId: string, @Body() dto: CreateBusinessPageDto) {
    return this.pages.create(userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Patch(':id')
  @ApiOperation({ summary: 'Update a business page' })
  update(@CurrentUser('id') userId: string, @Param('id') id: string, @Body() dto: UpdateBusinessPageDto) {
    return this.pages.update(id, userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Delete(':id')
  @ApiOperation({ summary: 'Delete a business page' })
  remove(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.pages.remove(id, userId);
  }
}