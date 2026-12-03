import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ExternalSource } from '../../entities';
import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';

export class CreateFeedDto {
  @ApiProperty({ enum: ExternalSource })
  @IsEnum(ExternalSource)
  source: ExternalSource;

  @ApiProperty()
  @IsString()
  name: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  baseUrl?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  apiKey?: string;
}

export class SyncFeedDto {
  @ApiProperty({ enum: ExternalSource })
  @IsEnum(ExternalSource)
  source: ExternalSource;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  enabled?: boolean;
}

export class ImportJobDto {
  @ApiProperty()
  @IsString()
  title: string;

  @ApiProperty()
  @IsString()
  description: string;

  @ApiProperty()
  @IsString()
  categoryId: string;

  @ApiProperty()
  @IsString()
  stateId: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  lgaId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  communityId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  externalUrl?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  externalId?: string;

  @ApiPropertyOptional()
  @IsEnum(ExternalSource)
  @IsOptional()
  source?: ExternalSource;

  @ApiPropertyOptional()
  minBudget?: number;

  @ApiPropertyOptional()
  maxBudget?: number;
}
