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
import { CurrentUser } from '../common/decorators/current-user.decorator';
import {
  AddSkillDto,
  CreateSavedSearchDto,
  PortfolioItemDto,
  UpdateClientProfileDto,
  UpdateUserDto,
  UpdateWorkerProfileDto,
} from './dto/users.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth('access-token')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get my full profile' })
  me(@CurrentUser('id') userId: string) {
    return this.users.me(userId);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update my account details' })
  updateMe(@CurrentUser('id') userId: string, @Body() dto: UpdateUserDto) {
    return this.users.updateMe(userId, dto);
  }

  @Get('me/dashboard-stats')
  @ApiOperation({ summary: 'Dashboard counters for the current user' })
  stats(@CurrentUser('id') userId: string) {
    return this.users.dashboardStats(userId);
  }

  @Patch('me/location')
  @ApiOperation({ summary: 'Update verified location' })
  updateLocation(
    @CurrentUser('id') userId: string,
    @Body()
    body: {
      stateId: string;
      lgaId: string;
      wardId?: string;
      communityId?: string;
      latitude?: number;
      longitude?: number;
    },
  ) {
    return this.users.updateLocation(userId, body);
  }

  @Patch('me/worker-profile')
  @ApiOperation({ summary: 'Update worker profile and skills' })
  updateWorker(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateWorkerProfileDto,
  ) {
    return this.users.updateWorkerProfile(userId, dto);
  }

  @Patch('me/client-profile')
  @ApiOperation({ summary: 'Update employer/company profile' })
  updateClient(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateClientProfileDto,
  ) {
    return this.users.updateClientProfile(userId, dto);
  }

  @Post('me/skills')
  @ApiOperation({ summary: 'Add a skill to my worker profile' })
  addSkill(@CurrentUser('id') userId: string, @Body() dto: AddSkillDto) {
    return this.users.addSkill(userId, dto);
  }

  @Delete('me/skills/:skillId')
  @ApiOperation({ summary: 'Remove a skill from my worker profile' })
  removeSkill(
    @CurrentUser('id') userId: string,
    @Param('skillId') skillId: string,
  ) {
    return this.users.removeSkill(userId, skillId);
  }

  @Post('me/portfolio')
  @ApiOperation({ summary: 'Add a portfolio item' })
  addPortfolio(@CurrentUser('id') userId: string, @Body() dto: PortfolioItemDto) {
    return this.users.addPortfolioItem(userId, dto);
  }

  @Delete('me/portfolio/:itemId')
  @ApiOperation({ summary: 'Remove a portfolio item' })
  removePortfolio(
    @CurrentUser('id') userId: string,
    @Param('itemId') itemId: string,
  ) {
    return this.users.removePortfolioItem(userId, itemId);
  }

  @Get('me/saved-jobs')
  @ApiOperation({ summary: 'List my saved jobs' })
  savedJobs(@CurrentUser('id') userId: string) {
    return this.users.savedJobs(userId);
  }

  @Post('me/saved-jobs/:jobId')
  @ApiOperation({ summary: 'Save a job' })
  saveJob(@CurrentUser('id') userId: string, @Param('jobId') jobId: string) {
    return this.users.saveJob(userId, jobId);
  }

  @Delete('me/saved-jobs/:jobId')
  @ApiOperation({ summary: 'Remove a saved job' })
  unsaveJob(@CurrentUser('id') userId: string, @Param('jobId') jobId: string) {
    return this.users.unsaveJob(userId, jobId);
  }

  @Get('me/recently-viewed')
  @ApiOperation({ summary: 'List recently viewed jobs' })
  recentlyViewed(@CurrentUser('id') userId: string) {
    return this.users.recentlyViewed(userId);
  }

  @Get('me/saved-searches')
  @ApiOperation({ summary: 'List saved searches / job alerts' })
  savedSearches(@CurrentUser('id') userId: string) {
    return this.users.savedSearches(userId);
  }

  @Post('me/saved-searches')
  @ApiOperation({ summary: 'Create a saved search' })
  createSavedSearch(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateSavedSearchDto,
  ) {
    return this.users.createSavedSearch(userId, dto);
  }

  @Delete('me/saved-searches/:id')
  @ApiOperation({ summary: 'Delete a saved search' })
  deleteSavedSearch(@CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.users.deleteSavedSearch(userId, id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a public profile' })
  findOne(@Param('id') id: string) {
    return this.users.findPublicProfile(id);
  }
}
