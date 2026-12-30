import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsDefined, IsEmail, IsEnum, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import {
  AccountType,
  ApplicationStatus,
  DisputeStatus,
  JobStatus,
  JobVisibility,
  ReportStatus,
  SubscriptionPlan,
  SubscriptionStatus,
  TransactionStatus,
  TransactionType,
  UserStatus,
  VerificationStatus,
} from '../../entities';
import { PaginationDto } from '../../common/dto/pagination.dto';

export class AdminUsersQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: AccountType }) @IsEnum(AccountType) @IsOptional() accountType?: AccountType;
  @ApiPropertyOptional({ enum: UserStatus }) @IsEnum(UserStatus) @IsOptional() status?: UserStatus;
  @ApiPropertyOptional({ enum: ['true', 'pending'] }) @IsString() @IsOptional() verified?: string;
  @ApiPropertyOptional({ enum: ['workers', 'clients'] }) @IsString() @IsOptional() role?: string;
  @ApiPropertyOptional({ enum: ['newest', 'trust', 'trust_low'] }) @IsString() @IsOptional() sort?: string;
}

export class AdminJobsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: JobStatus }) @IsEnum(JobStatus) @IsOptional() status?: JobStatus;
  @ApiPropertyOptional() @IsString() @IsOptional() promoted?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() reported?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() external?: string;
}

export class AdminApplicationsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ApplicationStatus }) @IsEnum(ApplicationStatus) @IsOptional() status?: ApplicationStatus;
}

export class AdminTransactionsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: TransactionStatus }) @IsEnum(TransactionStatus) @IsOptional() status?: TransactionStatus;
  @ApiPropertyOptional({ enum: TransactionType }) @IsEnum(TransactionType) @IsOptional() type?: TransactionType;
}

export class AdminSubscriptionsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: SubscriptionPlan }) @IsEnum(SubscriptionPlan) @IsOptional() plan?: SubscriptionPlan;
  @ApiPropertyOptional({ enum: SubscriptionStatus }) @IsEnum(SubscriptionStatus) @IsOptional() status?: SubscriptionStatus;
}

export class AdminReportsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ReportStatus }) @IsEnum(ReportStatus) @IsOptional() status?: ReportStatus;
  @ApiPropertyOptional() @IsString() @IsOptional() targetType?: string;
}

export class AdminDisputesQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: DisputeStatus }) @IsEnum(DisputeStatus) @IsOptional() status?: DisputeStatus;
}

export class AdminAuditQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsString() @IsOptional() entity?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() action?: string;
}

export class AdminLocationLogsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ['true', 'false'] }) @IsString() @IsOptional() verified?: string;
}

export class AdminVerificationQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: VerificationStatus }) @IsEnum(VerificationStatus) @IsOptional() status?: VerificationStatus;
  @ApiPropertyOptional() @IsString() @IsOptional() type?: string;
}

export class UpdateUserStatusDto {
  @ApiProperty({ enum: UserStatus }) @IsEnum(UserStatus) status: UserStatus;
  @ApiPropertyOptional() @IsString() @IsOptional() @MaxLength(500) reason?: string;
}

export class UpdateTrustScoreDto {
  @ApiProperty() @Type(() => Number) @IsInt() @Min(0) @Max(100) trustScore: number;
}

export class AdminUpdateUserDto {
  @ApiPropertyOptional() @IsString() @IsOptional() @MaxLength(120) fullName?: string;
  @ApiPropertyOptional() @IsEmail() @IsOptional() email?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() @MaxLength(40) phone?: string;
  @ApiPropertyOptional({ enum: AccountType }) @IsEnum(AccountType) @IsOptional() accountType?: AccountType;
  @ApiPropertyOptional({ enum: UserStatus }) @IsEnum(UserStatus) @IsOptional() status?: UserStatus;
  @ApiPropertyOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100) @IsOptional() trustScore?: number;
}

export class UpdateJobStatusDto {
  @ApiProperty({ enum: JobStatus }) @IsEnum(JobStatus) status: JobStatus;
  @ApiPropertyOptional() @IsString() @IsOptional() @MaxLength(500) reason?: string;
}

export class PromoteJobDto {
  @ApiProperty({ enum: JobVisibility }) @IsEnum(JobVisibility) visibility: JobVisibility;
  @ApiPropertyOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) @IsOptional() days?: number;
}

export class UpdateReportDto {
  @ApiProperty({ enum: ReportStatus }) @IsEnum(ReportStatus) status: ReportStatus;
  @ApiPropertyOptional() @IsString() @IsOptional() note?: string;
}

export class ResolveDisputeDto {
  @ApiProperty({ enum: DisputeStatus }) @IsEnum(DisputeStatus) status: DisputeStatus;
  @ApiPropertyOptional() @IsString() @IsOptional() @MaxLength(2000) resolution?: string;
}

export class UpdateSettingDto {
  @ApiProperty({ description: 'New value; must match the setting type' }) @IsDefined() value: unknown;
}

export class AnnouncementDto {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(120) title: string;
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(2000) body: string;
  @ApiProperty({ enum: ['ALL', 'WORKERS', 'CLIENTS', 'APPRENTICES', 'ADMINS'] }) @IsIn(['ALL', 'WORKERS', 'CLIENTS', 'APPRENTICES', 'ADMINS']) audience: 'ALL' | 'WORKERS' | 'CLIENTS' | 'APPRENTICES' | 'ADMINS';
  @ApiPropertyOptional({ enum: ['in_app', 'push'] }) @IsString() @IsOptional() channel?: string;
}

export class CreateAdminDto {
  @ApiProperty() @IsEmail() email: string;
  @ApiProperty() @IsString() @MinLength(2) fullName: string;
  @ApiProperty() @Matches(/^(?=.*[A-Za-z])(?=.*\d).{8,}$/, { message: 'Password needs at least 8 characters with a letter and a number' }) password: string;
}

export class ClooveConfigDto {
  @ApiPropertyOptional({ description: 'Cloove secret API key (clv_live_sk_...). Leave blank or masked to keep the current key.' })
  @IsString()
  @IsOptional()
  apiKey?: string;

  @ApiPropertyOptional({ description: 'Cloove webhook signing secret (whsec_...). Leave blank or masked to keep it.' })
  @IsString()
  @IsOptional()
  webhookSecret?: string;

  @ApiPropertyOptional() @IsString() @IsOptional() baseUrl?: string;
  @ApiPropertyOptional() @IsString() @IsOptional() checkoutBaseUrl?: string;
  @ApiPropertyOptional() @IsBoolean() @IsOptional() enabled?: boolean;
  @ApiPropertyOptional() @IsBoolean() @IsOptional() testMode?: boolean;
}

export class ToggleProviderDto {
  @ApiPropertyOptional() @IsBoolean() @IsOptional() enabled?: boolean;
}

export class UpdateProviderConfigDto {
  @ApiPropertyOptional({ enum: ['cloove', 'paystack', 'manual'] })
  @IsIn(['cloove', 'paystack', 'manual'])
  @IsOptional()
  activeProvider?: 'cloove' | 'paystack' | 'manual';

  @ApiPropertyOptional({ type: ClooveConfigDto })
  @ValidateNested()
  @Type(() => ClooveConfigDto)
  @IsOptional()
  cloove?: ClooveConfigDto;

  @ApiPropertyOptional({ type: ToggleProviderDto })
  @ValidateNested()
  @Type(() => ToggleProviderDto)
  @IsOptional()
  paystack?: ToggleProviderDto;

  @ApiPropertyOptional({ type: ToggleProviderDto })
  @ValidateNested()
  @Type(() => ToggleProviderDto)
  @IsOptional()
  manual?: ToggleProviderDto;
}

export class CreditWalletDto {
  @ApiProperty({ description: 'Amount in naira to credit' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amount: number;

  @ApiPropertyOptional({ description: 'Reference or note for the manual top-up' })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  note?: string;
}
