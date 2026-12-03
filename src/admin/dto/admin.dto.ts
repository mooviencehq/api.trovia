import { ApiPropertyOptional } from '@nestjs/swagger';
import { AccountType, JobStatus, UserStatus } from '../../entities';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';

export { AdminJobsQueryDto as AdminQueryDto };
export { UpdateSettingDto as UpdatePlatformSettingDto };

export class AdminUsersQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: AccountType })
  @IsEnum(AccountType)
  @IsOptional()
  accountType?: AccountType;

  @ApiPropertyOptional({ enum: UserStatus })
  @IsEnum(UserStatus)
  @IsOptional()
  status?: UserStatus;
}

export class AdminJobsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: JobStatus })
  @IsEnum(JobStatus)
  @IsOptional()
  status?: JobStatus;
}

export class UpdateUserStatusDto {
  @ApiPropertyOptional({ enum: UserStatus })
  @IsEnum(UserStatus)
  status: UserStatus;
}

export class UpdateSettingDto {
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  key?: string;

  @ApiPropertyOptional()
  @IsOptional()
  value?: unknown;
}
