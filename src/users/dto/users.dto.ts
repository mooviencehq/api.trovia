import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountType } from '../../entities';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  Min,
} from 'class-validator';

export class UpdateUserDto {
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  fullName?: string;

  @ApiPropertyOptional()
  @IsEmail()
  @IsOptional()
  email?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  phone?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  address?: string;

  @ApiPropertyOptional()
  @IsUrl()
  @IsOptional()
  avatarUrl?: string;

  @ApiPropertyOptional({ enum: AccountType })
  @IsEnum(AccountType)
  @IsOptional()
  accountType?: AccountType;
}

export class UpdateWorkerProfileDto {
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  headline?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  bio?: string;

  @ApiPropertyOptional()
  @IsInt()
  @Min(0)
  @IsOptional()
  yearsExperience?: number;

  @ApiPropertyOptional()
  @IsInt()
  @Min(0)
  @IsOptional()
  hourlyRate?: number;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  availability?: string;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  isAvailable?: boolean;

  @ApiPropertyOptional({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  skillIds?: string[];
}

export class UpdateApprenticeProfileDto {
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  goals?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  educationLevel?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  preferredTrade?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  availability?: string;
}

export class UpdateClientProfileDto {
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  companyName?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  companySize?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  industry?: string;

  @ApiPropertyOptional()
  @IsUrl()
  @IsOptional()
  website?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  about?: string;
}

export class AddSkillDto {
  @ApiProperty()
  @IsString()
  skillId: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  level?: string;
}

export class SuggestSkillDto {
  @ApiProperty({ example: 'Solar inverter repair' })
  @IsString()
  name: string;
}

export class PortfolioItemDto {
  @ApiProperty()
  @IsString()
  title: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional()
  @IsUrl()
  @IsOptional()
  imageUrl?: string;

  @ApiPropertyOptional()
  @IsUrl()
  @IsOptional()
  link?: string;
}

export class CreateSavedSearchDto {
  @ApiProperty()
  @IsString()
  name: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  query?: string;

  @ApiPropertyOptional()
  @IsOptional()
  filters?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  alertsEnabled?: boolean;
}

export class ReviewSummaryQuery {
  @ApiPropertyOptional({ default: 1 })
  @IsInt()
  @Min(1)
  @IsOptional()
  page?: number = 1;
}

export class WorkerSearchDto {
  @ApiPropertyOptional() @IsString() @IsOptional() search?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() skillId?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() categoryId?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() stateId?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() lgaId?: string;
  @ApiPropertyOptional({ enum: ['true', 'false'] }) @IsString() @IsOptional() available?: string;
  @ApiPropertyOptional({ enum: ['true', 'false'] }) @IsString() @IsOptional() acceptingApprentices?: string;
  @ApiPropertyOptional({ enum: ['true', 'false'] }) @IsString() @IsOptional() verified?: string;
  @ApiPropertyOptional({ enum: ['rating', 'jobs', 'rate_low', 'newest'] }) @IsString() @IsOptional() sort?: string;
  @ApiPropertyOptional() @Type(() => Number) @IsInt() @Min(1) @IsOptional() page?: number;
  @ApiPropertyOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) @IsOptional() limit?: number;
}
