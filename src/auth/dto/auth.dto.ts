import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountType } from '../../entities';
import {
  IsEmail,
  IsIn,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  Matches,
  ValidateIf,
} from 'class-validator';

/** Admin accounts are provisioned internally and can never be self-registered. */
export const SELF_SERVICE_ACCOUNT_TYPES = [
  AccountType.WORKER,
  AccountType.CLIENT,
  AccountType.BOTH,
  AccountType.APPRENTICE,
];

/** At least 8 characters with one letter and one number. */
export const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
export const PASSWORD_MESSAGE =
  'Password must be at least 8 characters and include a letter and a number';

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
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password: string;

  @ApiProperty({ enum: SELF_SERVICE_ACCOUNT_TYPES, example: AccountType.WORKER })
  @IsIn(SELF_SERVICE_ACCOUNT_TYPES, {
    message: 'Account type must be WORKER, CLIENT, BOTH or APPRENTICE',
  })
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

  @ApiPropertyOptional({ example: '12 Adeola Street, off Admiralty Way' })
  @IsString()
  @IsOptional()
  address?: string;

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

export class ResendOtpDto {
  @ApiProperty({ description: 'Email address or phone number the code was sent to' })
  @IsString()
  destination: string;

  @ApiPropertyOptional({ default: 'ACCOUNT_VERIFICATION' })
  @IsIn(['ACCOUNT_VERIFICATION', 'PASSWORD_RESET', 'PHONE_VERIFICATION'])
  @IsOptional()
  purpose?: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ description: 'Email or phone number on the account' })
  @IsString()
  identifier: string;
}

export class VerifyResetCodeDto {
  @ApiProperty({ description: 'Email or phone number on the account' })
  @IsString()
  identifier: string;

  @ApiProperty({ example: '123456' })
  @Matches(/^[0-9]{6}$/, { message: 'Enter the 6-digit code' })
  code: string;
}

export class ResetPasswordDto {
  @ApiProperty({ description: 'Token returned by /auth/password/verify-code' })
  @IsString()
  resetToken: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password: string;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  currentPassword: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  newPassword: string;
}
