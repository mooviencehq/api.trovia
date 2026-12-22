import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AccountType, DisputeStatus, ReportStatus } from '../entities';
import { PaginationDto } from '../common/dto/pagination.dto';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { TrustService } from './trust.service';
import {
  CreateDisputeDto,
  CreateReportDto,
  ResolveDisputeDto,
  ReviewVerificationDto,
  SubmitVerificationDto,
} from './dto/trust.dto';

@ApiTags('Trust & Safety')
@ApiBearerAuth('access-token')
@Controller('trust')
export class TrustController {
  constructor(private readonly trust: TrustService) {}

  @Get('verification/me')
  @ApiOperation({ summary: 'My verification badges' })
  myBadges(@CurrentUser('id') userId: string) {
    return this.trust.myBadges(userId);
  }

  @Post('verification')
  @ApiOperation({ summary: 'Submit a verification badge for review' })
  submit(@CurrentUser('id') userId: string, @Body() dto: SubmitVerificationDto) {
    return this.trust.submitVerification(userId, dto);
  }

  @Roles(AccountType.ADMIN)
  @Get('verification/pending')
  @ApiOperation({ summary: 'Admin: pending verification requests' })
  pending() {
    return this.trust.pendingVerifications();
  }

  @Roles(AccountType.ADMIN)
  @Patch('verification/:id')
  @ApiOperation({ summary: 'Admin: approve or reject a verification' })
  review(@Param('id') id: string, @Body() dto: ReviewVerificationDto) {
    return this.trust.reviewVerification(id, dto);
  }

  @Post('disputes')
  @ApiOperation({ summary: 'Open a dispute' })
  createDispute(@CurrentUser('id') userId: string, @Body() dto: CreateDisputeDto) {
    return this.trust.createDispute(userId, dto);
  }

  @Get('disputes/mine')
  @ApiOperation({ summary: 'My disputes' })
  myDisputes(@CurrentUser('id') userId: string) {
    return this.trust.myDisputes(userId);
  }

  @Roles(AccountType.ADMIN)
  @Get('disputes')
  @ApiOperation({ summary: 'Admin: all disputes' })
  allDisputes(@Query('status') status?: DisputeStatus) {
    return this.trust.allDisputes(status);
  }

  @Roles(AccountType.ADMIN)
  @Patch('disputes/:id')
  @ApiOperation({ summary: 'Admin: resolve a dispute' })
  resolve(@Param('id') id: string, @Body() dto: ResolveDisputeDto) {
    return this.trust.resolveDispute(id, dto);
  }

  @Post('reports')
  @ApiOperation({ summary: 'Report a user, job or message' })
  report(@CurrentUser('id') userId: string, @Body() dto: CreateReportDto) {
    return this.trust.createReport(userId, dto);
  }

  @Roles(AccountType.ADMIN)
  @Get('reports')
  @ApiOperation({ summary: 'Admin: all reports' })
  reports(@Query() query: PaginationDto, @Query('status') status?: ReportStatus) {
    return this.trust.reports({ page: query.page, limit: query.limit, status });
  }
}
