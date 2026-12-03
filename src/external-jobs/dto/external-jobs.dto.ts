import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ExternalSource } from '@prisma/client';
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
