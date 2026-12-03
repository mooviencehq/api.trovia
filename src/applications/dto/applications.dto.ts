import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ApplicationStatus } from '../../entities';
import { IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';

export class ApplicationsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ApplicationStatus })
  @IsEnum(ApplicationStatus)
  @IsOptional()
  status?: ApplicationStatus;
}

export class CreateApplicationDto {
  @ApiProperty()
  @IsString()
  jobId: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  coverLetter?: string;

  @ApiPropertyOptional()
  @IsInt()
  @Min(0)
  @IsOptional()
  proposedAmount?: number;
}

export class UpdateApplicationStatusDto {
  @ApiProperty({ enum: ApplicationStatus })
  @IsEnum(ApplicationStatus)
  status: ApplicationStatus;
}

export class UpdateApplicationDto extends UpdateApplicationStatusDto {
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  coverLetter?: string;

  @ApiPropertyOptional()
  @IsInt()
  @Min(0)
  @IsOptional()
  proposedAmount?: number;
}
