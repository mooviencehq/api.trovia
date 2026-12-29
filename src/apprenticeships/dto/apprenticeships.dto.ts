import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';

export class UpdateApprenticeSettingsDto {
  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  acceptsApprentices?: boolean;

  @ApiPropertyOptional({ type: [Number] })
  @IsArray()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @IsOptional()
  apprenticePeriods?: number[];
}

export class CreateApprenticePaymentPlanDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  totalAmount: number;

  @ApiPropertyOptional({ default: 'NGN' })
  @IsString()
  @IsOptional()
  currency?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsInt()
  @Min(1)
  @IsOptional()
  installments?: number;

  @ApiPropertyOptional({ default: 'monthly' })
  @IsString()
  @IsOptional()
  schedule?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  note?: string;
}

export class CreateApprenticeshipRequestDto {
  @ApiProperty()
  @IsString()
  artisanId: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  requestedPeriodMonths: number;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  message?: string;
}

export class UpdateApprenticeshipRequestStatusDto {
  @ApiProperty({ enum: ['ACCEPTED', 'REJECTED'] })
  @IsString()
  status: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  paymentPlanId?: string;
}
