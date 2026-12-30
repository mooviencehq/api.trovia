import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  ExperienceLevel,
  JobStatus,
  JobVisibility,
  PaymentType,
} from '../../entities';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';

export class CreateJobDto {
  @ApiProperty({ example: 'Kitchen cabinet installation' })
  @IsString()
  title: string;

  @ApiProperty()
  @IsString()
  description: string;

  @ApiProperty()
  @IsString()
  categoryId: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  subcategoryId?: string;

  @ApiProperty()
  @IsString()
  stateId: string;

  @ApiProperty()
  @IsString()
  lgaId: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  wardId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  communityId?: string;

  @ApiPropertyOptional({ default: 10 })
  @IsInt()
  @Min(1)
  @IsOptional()
  radiusKm?: number;

  @ApiPropertyOptional()
  @IsInt()
  @Min(0)
  @IsOptional()
  minBudget?: number;

  @ApiPropertyOptional()
  @IsInt()
  @Min(0)
  @IsOptional()
  maxBudget?: number;

  @ApiPropertyOptional({ enum: PaymentType })
  @IsEnum(PaymentType)
  @IsOptional()
  paymentType?: PaymentType;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  negotiable?: boolean;

  @ApiPropertyOptional({ enum: ExperienceLevel })
  @IsEnum(ExperienceLevel)
  @IsOptional()
  experienceLevel?: ExperienceLevel;

  @ApiPropertyOptional({ default: 1 })
  @IsInt()
  @Min(1)
  @IsOptional()
  workersNeeded?: number;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  availability?: string;

  @ApiPropertyOptional()
  @IsDateString()
  @IsOptional()
  deadline?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  duration?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  skillIds?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Attachment URLs' })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  attachments?: string[];

  @ApiPropertyOptional({ enum: JobVisibility })
  @IsEnum(JobVisibility)
  @IsOptional()
  visibility?: JobVisibility;

  @ApiPropertyOptional({ description: 'Publish immediately' })
  @IsBoolean()
  @IsOptional()
  publish?: boolean;

  @ApiPropertyOptional({ description: 'Pro this job is a direct request to' })
  @IsString()
  @IsOptional()
  requestedWorkerId?: string;
}

export class UpdateJobDto extends PartialType(CreateJobDto) {}

export class JobQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: JobStatus })
  @IsEnum(JobStatus)
  @IsOptional()
  status?: JobStatus;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  stateId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  lgaId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  communityId?: string;

  @ApiPropertyOptional({ type: Number })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  minBudget?: number;

  @ApiPropertyOptional({ type: Number })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  maxBudget?: number;

  @ApiPropertyOptional({ description: 'Comma separated skill IDs' })
  @IsString()
  @IsOptional()
  skillIds?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  featured?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  urgent?: string;

  @ApiPropertyOptional({ enum: ['newest', 'budget_high', 'budget_low', 'deadline'] })
  @IsString()
  @IsOptional()
  sort?: string;

  @ApiPropertyOptional({ enum: JobVisibility })
  @IsEnum(JobVisibility)
  @IsOptional()
  visibility?: JobVisibility;
}

export class UpdateJobStatusDto {
  @ApiProperty({ enum: JobStatus })
  @IsEnum(JobStatus)
  status: JobStatus;
}

export class AgreeJobPriceDto {
  @ApiProperty({ description: 'Cost of materials in naira (paid to the pro at funding)' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  materialsCost: number;

  @ApiProperty({ description: 'Cost of workmanship in naira (held in escrow until approval)' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  workmanshipCost: number;

  @ApiPropertyOptional({ description: 'Ask a Trovia agent to monitor the job (extra fee)' })
  @IsBoolean()
  @IsOptional()
  agentMonitoring?: boolean;
}

export class ProgressMediaDto {
  @ApiProperty()
  @IsString()
  url: string;

  @ApiPropertyOptional({ enum: ['image', 'video'], default: 'image' })
  @IsString()
  @IsOptional()
  type?: string;
}

export class AddJobProgressDto {
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  note?: string;

  @ApiPropertyOptional({ type: [ProgressMediaDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProgressMediaDto)
  @IsOptional()
  media?: ProgressMediaDto[];
}
