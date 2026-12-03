import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BadgeType, DisputeStatus, VerificationStatus } from '../../entities';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { UserStatus } from '../../entities';

export class SubmitVerificationDto {
  @ApiProperty({ enum: BadgeType })
  @IsEnum(BadgeType)
  type: BadgeType;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  documentUrl?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  note?: string;
}

export class ReviewVerificationDto {
  @ApiProperty({ enum: VerificationStatus })
  @IsEnum(VerificationStatus)
  status: VerificationStatus;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  note?: string;
}

export class CreateDisputeDto {
  @ApiProperty()
  @IsString()
  againstId: string;

  @ApiProperty()
  @IsString()
  reason: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  jobId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  description?: string;
}

export class ResolveDisputeDto {
  @ApiProperty({ enum: DisputeStatus })
  @IsEnum(DisputeStatus)
  status: DisputeStatus;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  resolution?: string;
}

export class CreateReportDto {
  @ApiProperty()
  @IsString()
  targetType: string;

  @ApiProperty()
  @IsString()
  targetId: string;

  @ApiProperty()
  @IsString()
  reason: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  details?: string;
}

export class UpdateUserStatusDto {
  @ApiPropertyOptional({ enum: UserStatus })
  @IsEnum(UserStatus)
  @IsOptional()
  status?: UserStatus;

  @ApiPropertyOptional()
  @IsOptional()
  trustScore?: number;
}
