import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { JobVisibility, SubscriptionPlan } from '../../entities';
import { IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';

export class InitializePaymentDto {
  @ApiProperty({ description: 'Amount in Naira' })
  @IsInt()
  @Min(100)
  amount: number;

  @ApiPropertyOptional({ description: 'Receipt email (defaults to account email)' })
  @IsString()
  @IsOptional()
  email?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  jobId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  callbackUrl?: string;
}

export class EscrowDepositDto {
  @ApiProperty()
  @IsString()
  jobId: string;

  @ApiProperty({ description: 'Amount in Naira' })
  @IsInt()
  @Min(100)
  amount: number;
}

export class ReleaseEscrowDto {
  @ApiProperty()
  @IsString()
  jobId: string;
}

export class WithdrawDto {
  @ApiProperty({ description: 'Amount in Naira' })
  @IsInt()
  @Min(100)
  amount: number;
}

export class SubscribeDto {
  @ApiProperty({ enum: SubscriptionPlan })
  @IsEnum(SubscriptionPlan)
  plan: SubscriptionPlan;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  callbackUrl?: string;
}

export class FeatureJobDto {
  @ApiProperty({ enum: JobVisibility })
  @IsEnum(JobVisibility)
  visibility: JobVisibility;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  callbackUrl?: string;
}

export { InitializePaymentDto as FundWalletDto };
export { SubscribeDto as CreateSubscriptionDto };
export { FeatureJobDto as FeaturedListingDto };
export { WithdrawDto as UpdateBankAccountDto };
