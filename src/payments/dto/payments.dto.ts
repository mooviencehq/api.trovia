import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { JobVisibility, SubscriptionPlan, TransactionStatus, TransactionType } from '../../entities';
import { PaginationDto } from '../../common/dto/pagination.dto';

const SOURCES = ['wallet', 'card'] as const;

export class InitializePaymentDto {
  @ApiProperty({ description: 'Amount in naira' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amount: number;

  @ApiPropertyOptional({ description: 'Where Paystack returns the user (must be on the frontend)' })
  @IsString()
  @IsOptional()
  callbackUrl?: string;
}

export class EscrowDepositDto {
  @ApiProperty() @IsString() jobId: string;

  @ApiProperty({ description: 'Amount in naira' })
  @Type(() => Number)
  @IsInt()
  @Min(100)
  amount: number;

  @ApiPropertyOptional({ enum: SOURCES, default: 'card' }) @IsIn(SOURCES) @IsOptional() source?: 'wallet' | 'card';
  @ApiPropertyOptional() @IsString() @IsOptional() callbackUrl?: string;
}

export class FundJobSplitDto {
  @ApiProperty() @IsString() jobId: string;
  @ApiPropertyOptional({ enum: SOURCES, default: 'card' }) @IsIn(SOURCES) @IsOptional() source?: 'wallet' | 'card';
  @ApiPropertyOptional() @IsString() @IsOptional() callbackUrl?: string;
}

export class ReleaseEscrowDto {
  @ApiProperty() @IsString() jobId: string;
  @ApiPropertyOptional({ description: 'Which hired worker to pay (needed when several were hired)' })
  @IsString()
  @IsOptional()
  workerId?: string;
  @ApiPropertyOptional({ description: 'Part-payment in naira; defaults to everything held' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  amount?: number;
}

export class RefundEscrowDto {
  @ApiProperty() @IsString() jobId: string;
}

export class WithdrawDto {
  @ApiProperty({ description: 'Amount in naira' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amount: number;
}

export class SubscribeDto {
  @ApiProperty({ enum: SubscriptionPlan }) @IsEnum(SubscriptionPlan) plan: SubscriptionPlan;
  @ApiPropertyOptional({ enum: SOURCES, default: 'card' }) @IsIn(SOURCES) @IsOptional() source?: 'wallet' | 'card';
  @ApiPropertyOptional() @IsString() @IsOptional() callbackUrl?: string;
}

export class FeatureJobDto {
  @ApiProperty({ enum: JobVisibility }) @IsEnum(JobVisibility) visibility: JobVisibility;

  @ApiPropertyOptional({ description: 'How long the promotion runs', default: 7 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  @IsOptional()
  durationDays?: number;

  @ApiPropertyOptional({ enum: SOURCES, default: 'card' }) @IsIn(SOURCES) @IsOptional() source?: 'wallet' | 'card';
  @ApiPropertyOptional() @IsString() @IsOptional() callbackUrl?: string;
}

export class ResolveBankAccountDto {
  @ApiProperty({ example: '0123456789' })
  @Matches(/^\d{10}$/, { message: 'Account number must be 10 digits' })
  accountNumber: string;

  @ApiProperty({ example: '058', description: 'Bank code' })
  @IsString()
  bankCode: string;
}

export class UpdateBankAccountDto {
  @ApiProperty({ example: '0123456789' })
  @Matches(/^\d{10}$/, { message: 'Account number must be 10 digits' })
  accountNumber: string;

  @ApiProperty({ example: '058', description: 'Paystack bank code' })
  @IsString()
  bankCode: string;

  @ApiPropertyOptional({ description: 'Used if the provider does not return a name' })
  @IsString()
  @IsOptional()
  accountName?: string;

  @ApiPropertyOptional({ description: 'Bank name, used when the provider does not return it' })
  @IsString()
  @IsOptional()
  bankName?: string;
}

export class TransactionsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: TransactionType }) @IsEnum(TransactionType) @IsOptional() type?: TransactionType;
  @ApiPropertyOptional({ enum: TransactionStatus }) @IsEnum(TransactionStatus) @IsOptional() status?: TransactionStatus;
}
