import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { AuthService } from './auth.service';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RefreshTokenDto,
  RegisterDto,
  ResendOtpDto,
  ResetPasswordDto,
  VerifyOtpDto,
  VerifyResetCodeDto,
} from './dto/auth.dto';

/** Tight limits on endpoints that accept credentials or codes. */
const STRICT = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle(STRICT)
  @Post('register')
  @ApiOperation({ summary: 'Create a worker, client or dual-role account and send a verification code' })
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Public()
  @Throttle(STRICT)
  @HttpCode(200)
  @Post('login')
  @ApiOperation({
    summary: 'Log in with email or phone and password',
    description:
      'Returns tokens and a role-based redirectTo. Unverified accounts receive requiresVerification=true and a new code instead.',
  })
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Public()
  @Throttle(STRICT)
  @HttpCode(200)
  @Post('otp/verify')
  @ApiOperation({ summary: 'Verify a 6-digit code. Account verification signs the user in.' })
  verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.auth.verifyOtp(dto);
  }

  @Public()
  @Throttle(STRICT)
  @HttpCode(200)
  @Post('otp/resend')
  @ApiOperation({ summary: 'Send a fresh code (60s cooldown per destination)' })
  resendOtp(@Body() dto: ResendOtpDto) {
    return this.auth.resendOtp(dto);
  }

  /** Kept for older clients; behaves like otp/resend. */
  @Public()
  @Throttle(STRICT)
  @HttpCode(200)
  @Post('otp/request')
  @ApiOperation({ summary: 'Deprecated alias of otp/resend' })
  requestOtp(@Body() dto: ResendOtpDto) {
    return this.auth.resendOtp(dto);
  }

  @Public()
  @Throttle(STRICT)
  @HttpCode(200)
  @Post('password/forgot')
  @ApiOperation({ summary: 'Send a password reset code to the account email or phone' })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto);
  }

  @Public()
  @Throttle(STRICT)
  @HttpCode(200)
  @Post('password/verify-code')
  @ApiOperation({ summary: 'Exchange a reset code for a short-lived reset token' })
  verifyResetCode(@Body() dto: VerifyResetCodeDto) {
    return this.auth.verifyResetCode(dto);
  }

  @Public()
  @Throttle(STRICT)
  @HttpCode(200)
  @Post('password/reset')
  @ApiOperation({ summary: 'Set a new password using a reset token' })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto);
  }

  @ApiBearerAuth('access-token')
  @Throttle(STRICT)
  @HttpCode(200)
  @Post('password/change')
  @ApiOperation({ summary: 'Change password while signed in (signs out other sessions)' })
  changePassword(@CurrentUser('id') userId: string, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(userId, dto);
  }

  @Public()
  @HttpCode(200)
  @Post('refresh')
  @ApiOperation({ summary: 'Exchange a refresh token for new tokens' })
  refresh(@Body() dto: RefreshTokenDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @ApiBearerAuth('access-token')
  @Get('me')
  @ApiOperation({ summary: 'Get the authenticated account' })
  me(@CurrentUser('id') userId: string) {
    return this.auth.me(userId);
  }

  @ApiBearerAuth('access-token')
  @HttpCode(200)
  @Post('logout')
  @ApiOperation({ summary: 'Log out (client discards tokens)' })
  logout() {
    return { message: 'Logged out' };
  }
}
