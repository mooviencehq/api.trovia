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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccountType } from '../entities';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CvService } from './cv.service';
import {
  CreateCvTemplateDto,
  CreateResumeDto,
  UpdateCvTemplateDto,
  UpdateResumeDto,
} from './dto/cv.dto';

@ApiTags('CV')
@Controller('cv')
export class CvController {
  constructor(private readonly cv: CvService) {}

  // Templates
  @Public()
  @Get('templates')
  @ApiOperation({ summary: 'List CV templates' })
  listTemplates(@Query('all') all?: string) {
    return this.cv.listTemplates(all !== 'true');
  }

  @Public()
  @Get('templates/:id')
  @ApiOperation({ summary: 'Get a CV template' })
  getTemplate(@Param('id') id: string) {
    return this.cv.getTemplate(id);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Post('templates')
  @ApiOperation({ summary: 'Admin: create CV template' })
  createTemplate(@Body() dto: CreateCvTemplateDto) {
    return this.cv.createTemplate(dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Patch('templates/:id')
  @ApiOperation({ summary: 'Admin: update CV template' })
  updateTemplate(@Param('id') id: string, @Body() dto: UpdateCvTemplateDto) {
    return this.cv.updateTemplate(id, dto);
  }

  @ApiBearerAuth('access-token')
  @Roles(AccountType.ADMIN)
  @Delete('templates/:id')
  @ApiOperation({ summary: 'Admin: delete CV template' })
  deleteTemplate(@Param('id') id: string) {
    return this.cv.deleteTemplate(id);
  }

  // Resumes (auth required)
  @ApiBearerAuth('access-token')
  @Get('resumes')
  @ApiOperation({ summary: 'List my CVs' })
  listResumes(@CurrentUser('id') userId: string) {
    return this.cv.listResumes(userId);
  }

  @ApiBearerAuth('access-token')
  @Get('resumes/:id')
  @ApiOperation({ summary: 'Get a CV' })
  getResume(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.cv.getResume(id, userId);
  }

  @ApiBearerAuth('access-token')
  @Post('resumes')
  @ApiOperation({ summary: 'Create a CV' })
  createResume(@CurrentUser('id') userId: string, @Body() dto: CreateResumeDto) {
    return this.cv.createResume(userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Patch('resumes/:id')
  @ApiOperation({ summary: 'Update a CV' })
  updateResume(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateResumeDto,
  ) {
    return this.cv.updateResume(id, userId, dto);
  }

  @ApiBearerAuth('access-token')
  @Delete('resumes/:id')
  @ApiOperation({ summary: 'Delete a CV' })
  deleteResume(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.cv.deleteResume(id, userId);
  }
}
