import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountType } from '../../entities';
import {
  IsEmail,
  IsEnum,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  Matches,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'Chinedu Okafor' })
  @IsString()
  fullName: string;

  @ApiPropertyOptional({ example: 'chinedu@example.com' })
  @ValidateIf((o: RegisterDto) => !o.phone)
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: '+2348012345678' })
  @ValidateIf((o: RegisterDto) => !o.email)
  @Matches(/^\+?[0-9]{10,15}$/, { message: 'Enter a valid phone number' })
  phone?: string;

  @ApiProperty({ minLength: 8, example: 'Password123!' })
  @IsString()
  @MinLength(8)
  password: string;

  @ApiProperty({ enum: AccountType, example: AccountType.WORKER })
  @IsEnum(AccountType)
  accountType: AccountType;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  stateId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  lgaId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  wardId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  communityId?: string;

  @ApiPropertyOptional()
  @IsLatitude()
  @IsOptional()
  latitude?: number;

  @ApiPropertyOptional()
  @IsLongitude()
  @IsOptional()
  longitude?: number;
}

export class LoginDto {
  @ApiProperty({ description: 'Email or phone number' })
  @IsString()
  identifier: string;

  @ApiProperty()
  @IsString()
  password: string;
}

export class RequestOtpDto {
  @ApiProperty({ description: 'Email address or phone number' })
  @IsString()
  destination: string;

  @ApiPropertyOptional({ default: 'PHONE_VERIFICATION' })
  @IsString()
  @IsOptional()
  purpose?: string;
}

export class VerifyOtpDto {
  @ApiProperty()
  @IsString()
  destination: string;

  @ApiProperty({ example: '123456' })
  @Matches(/^[0-9]{6}$/)
  code: string;

  @ApiPropertyOptional({ default: 'PHONE_VERIFICATION' })
  @IsString()
  @IsOptional()
  purpose?: string;
}

export class RefreshTokenDto {
  @ApiProperty()
  @IsString()
  refreshToken: string;
}
