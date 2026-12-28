import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  Optional,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { AccountType, Otp, User, UserStatus } from '../entities';
import { IsNull, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { randomInt } from 'crypto';
import { SettingsService } from '../settings/settings.service';
import { MailService } from '../mail/mail.service';
import { PaymentsService } from '../payments/payments.service';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResendOtpDto,
  ResetPasswordDto,
  VerifyOtpDto,
  VerifyResetCodeDto,
} from './dto/auth.dto';
import { relationsOf } from '../common/utils/relations';

const USER_RELATIONS = [
  'workerProfile',
  'workerProfile.skills',
  'workerProfile.skills.skill',
  'workerProfile.skills.skill.category',
  'workerProfile.portfolio',
  'clientProfile',
  'badges',
  'wallet',
  'state',
  'lga',
  'ward',
  'community',
];

export const OTP_PURPOSE = {
  ACCOUNT_VERIFICATION: 'ACCOUNT_VERIFICATION',
  PASSWORD_RESET: 'PASSWORD_RESET',
  PHONE_VERIFICATION: 'PHONE_VERIFICATION',
} as const;

/** Seconds a user must wait before another code is sent to the same destination. */
const RESEND_COOLDOWN_SECONDS = 60;
/** Wrong guesses allowed per code before it is burned. */
const MAX_OTP_ATTEMPTS = 5;
const RESET_TOKEN_TTL = '15m';

/** Where each actor lands after signing in. BOTH starts in the worker workspace. */
export function homePathFor(accountType: AccountType | string) {
  switch (accountType) {
    case AccountType.ADMIN:
      return '/admin/overview';
    case AccountType.CLIENT:
      return '/client/overview';
    default:
      return '/dashboard/overview';
  }
}

/** True when a token was issued before the account's last password change. */
export function issuedBeforePasswordChange(iat: number | undefined, changedAt?: Date | null) {
  if (!changedAt || !iat) return false;
  return iat < Math.floor(new Date(changedAt).getTime() / 1000);
}

function maskDestination(destination: string) {
  if (destination.includes('@')) {
    const [name, domain] = destination.split('@');
    const visible = name.slice(0, Math.min(2, name.length));
    return `${visible}${'*'.repeat(Math.max(name.length - visible.length, 3))}@${domain}`;
  }
  return `${destination.slice(0, 4)}****${destination.slice(-4)}`;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Otp) private readonly otps: Repository<Otp>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    @Optional() private readonly settings?: SettingsService,
    @Optional() private readonly payments?: PaymentsService,
  ) {}

  private async setting<K extends 'auth.requireEmailVerification' | 'auth.allowSelfRegistration'>(key: K, fallback: boolean) {
    if (!this.settings) return fallback;
    return (await this.settings.get(key)) as boolean;
  }

  private get exposeDevOtp() {
    return this.config.get('NODE_ENV') !== 'production';
  }

  private findByIdentifier(identifier: string) {
    const value = identifier.trim();
    return this.users.findOne({
      where: [{ email: value.toLowerCase() }, { phone: value }],
    });
  }

  private isVerified(user: Pick<User, 'emailVerified' | 'phoneVerified'>) {
    return Boolean(user.emailVerified || user.phoneVerified);
  }

  /** Email is preferred for verification codes; phone is used when there is no email. */
  private verificationDestination(user: Pick<User, 'email' | 'phone'>) {
    return (user.email || user.phone) as string;
  }

  // ---------------------------------------------------------------
  // Registration & login
  // ---------------------------------------------------------------

  async register(dto: RegisterDto) {
    if (!(await this.setting('auth.allowSelfRegistration', true))) {
      throw new ForbiddenException('New sign-ups are paused right now. Please try again later.');
    }
    if (!dto.email && !dto.phone) {
      throw new BadRequestException('Email or phone number is required');
    }

    const existing = await this.users.findOne({
      where: [
        ...(dto.email ? [{ email: dto.email.toLowerCase() }] : []),
        ...(dto.phone ? [{ phone: dto.phone }] : []),
      ],
    });
    if (existing) {
      throw new ConflictException('An account with that email or phone already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const wantsWorker =
      dto.accountType === AccountType.WORKER || dto.accountType === AccountType.BOTH;
    const wantsClient =
      dto.accountType === AccountType.CLIENT || dto.accountType === AccountType.BOTH;
    const locationVerified = Boolean(dto.communityId && dto.latitude && dto.longitude);

    const user = this.users.create({
      fullName: dto.fullName.trim(),
      email: dto.email?.toLowerCase(),
      phone: dto.phone,
      passwordHash,
      accountType: dto.accountType,
      stateId: dto.stateId,
      lgaId: dto.lgaId,
      wardId: dto.wardId,
      communityId: dto.communityId,
      latitude: dto.latitude,
      longitude: dto.longitude,
      locationVerified,
      locationVerifiedAt: locationVerified ? new Date() : null,
      workerProfile: wantsWorker ? ({} as any) : undefined,
      clientProfile: wantsClient ? ({} as any) : undefined,
      wallet: {} as any,
    } as any) as unknown as User;

    await this.users.save(user);

    // New workers get a short free trial of a paid plan; after it ends they fall back to the free plan.
    if (wantsWorker && this.payments) {
      this.payments.startTrial(user.id).catch(() => undefined);
    }

    // With verification switched off by an admin, the new account is signed straight in.
    if (!(await this.setting('auth.requireEmailVerification', true))) {
      if (user.email) user.emailVerified = true;
      else user.phoneVerified = true;
      await this.users.save(user);
      return this.createSession(user);
    }

    const destination = this.verificationDestination(user);
    const code = await this.issueOtp(destination, OTP_PURPOSE.ACCOUNT_VERIFICATION, user.id);

    return {
      requiresVerification: true,
      destination,
      maskedDestination: maskDestination(destination),
      resendAvailableIn: RESEND_COOLDOWN_SECONDS,
      message: `Account created. Enter the 6-digit code sent to ${maskDestination(destination)}.`,
      ...(this.exposeDevOtp ? { devOtp: code } : {}),
    };
  }

  async login(dto: LoginDto) {
    const user = await this.findByIdentifier(dto.identifier);
    if (!user?.passwordHash) {
      throw new UnauthorizedException('Incorrect email/phone or password');
    }
    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Incorrect email/phone or password');

    if (user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException(
        user.status === UserStatus.SUSPENDED
          ? 'This account has been suspended. Contact support for help.'
          : 'This account is not active',
      );
    }

    // Unverified accounts must confirm their email/phone before getting a session.
    if (user.accountType !== AccountType.ADMIN && !this.isVerified(user) && (await this.setting('auth.requireEmailVerification', true))) {
      const destination = this.verificationDestination(user);
      let code: string | undefined;
      let resendAvailableIn = RESEND_COOLDOWN_SECONDS;
      try {
        code = await this.issueOtp(destination, OTP_PURPOSE.ACCOUNT_VERIFICATION, user.id);
      } catch (err) {
        // A code was sent moments ago; let the user enter it rather than failing login.
        if (err instanceof HttpException && err.getStatus() === HttpStatus.TOO_MANY_REQUESTS) {
          resendAvailableIn = (err.getResponse() as any).retryAfter ?? RESEND_COOLDOWN_SECONDS;
        } else {
          throw err;
        }
      }
      return {
        requiresVerification: true,
        destination,
        maskedDestination: maskDestination(destination),
        resendAvailableIn,
        message: 'Please verify your account to continue.',
        ...(this.exposeDevOtp && code ? { devOtp: code } : {}),
      };
    }

    return this.createSession(user);
  }

  async me(userId: string) {
    const user = await this.users.findOne({
      where: { id: userId },
      relations: relationsOf(USER_RELATIONS),
    });
    if (!user) throw new NotFoundException('User not found');
    const { passwordHash, twoFactorSecret, ...safe } = user as any;
    return safe;
  }

  private async createSession(user: User) {
    const tokens = await this.signTokens(user);
    const profile = await this.me(user.id);
    return { ...tokens, user: profile, redirectTo: homePathFor(user.accountType) };
  }

  // ---------------------------------------------------------------
  // One-time codes
  // ---------------------------------------------------------------

  private otpTtlMinutes() {
    return Number(this.config.get('OTP_TTL_MINUTES', 10));
  }

  async issueOtp(destination: string, purpose: string, userId?: string) {
    const latest = await this.otps.findOne({
      where: { destination, purpose },
      order: { createdAt: 'DESC' },
    });
    if (latest) {
      // createdAt comes from the database clock and is stored without a timezone, so it can be
      // hours off once read back. expiresAt is written by this process, so derive the issue time from it.
      const issuedAt = new Date(latest.expiresAt).getTime() - this.otpTtlMinutes() * 60 * 1000;
      const elapsed = (Date.now() - issuedAt) / 1000;
      if (elapsed < RESEND_COOLDOWN_SECONDS) {
        const retryAfter = Math.ceil(RESEND_COOLDOWN_SECONDS - elapsed);
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            message: `Please wait ${retryAfter}s before requesting another code`,
            retryAfter,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    // Only the newest code for a destination/purpose is ever valid.
    await this.otps.update(
      { destination, purpose, consumedAt: IsNull() },
      { consumedAt: new Date() },
    );

    const code = String(randomInt(100000, 1000000));
    const codeHash = await bcrypt.hash(code, 10);
    const ttl = this.otpTtlMinutes();
    await this.otps.save(
      this.otps.create({
        destination,
        codeHash,
        purpose,
        userId,
        expiresAt: new Date(Date.now() + ttl * 60 * 1000),
      }),
    );
    await this.mail.sendOtp(destination, code, purpose);
    return code;
  }

  /** Checks a code and burns it on success, or counts the failed attempt. */
  private async consumeOtp(destination: string, purpose: string, code: string) {
    const record = await this.otps.findOne({
      where: { destination, purpose, consumedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    if (!record || new Date(record.expiresAt) < new Date()) {
      throw new BadRequestException('This code has expired. Request a new one.');
    }
    if (record.attempts >= MAX_OTP_ATTEMPTS) {
      throw new BadRequestException('Too many incorrect attempts. Request a new code.');
    }
    const valid = await bcrypt.compare(code, record.codeHash);
    if (!valid) {
      record.attempts += 1;
      await this.otps.save(record);
      const left = MAX_OTP_ATTEMPTS - record.attempts;
      throw new BadRequestException(
        left > 0
          ? `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.`
          : 'Too many incorrect attempts. Request a new code.',
      );
    }
    record.consumedAt = new Date();
    await this.otps.save(record);
    return record;
  }

  /** Resend a code. Responds the same way whether or not the account exists. */
  async resendOtp(dto: ResendOtpDto) {
    const purpose = dto.purpose || OTP_PURPOSE.ACCOUNT_VERIFICATION;
    const user = await this.findByIdentifier(dto.destination);
    let code: string | undefined;

    if (user && user.status === UserStatus.ACTIVE) {
      const destination = dto.destination.includes('@')
        ? dto.destination.trim().toLowerCase()
        : dto.destination.trim();
      const needsCode =
        purpose === OTP_PURPOSE.PASSWORD_RESET || !this.isVerified(user);
      if (needsCode) {
        // Cooldown errors are surfaced so the UI can show an accurate timer.
        code = await this.issueOtp(destination, purpose, user.id);
      }
    }

    return {
      message: 'If the details match an account, a new code is on its way.',
      resendAvailableIn: RESEND_COOLDOWN_SECONDS,
      ...(this.exposeDevOtp && code ? { devOtp: code } : {}),
    };
  }

  async verifyOtp(dto: VerifyOtpDto) {
    const purpose = dto.purpose || OTP_PURPOSE.ACCOUNT_VERIFICATION;
    const destination = dto.destination.includes('@')
      ? dto.destination.trim().toLowerCase()
      : dto.destination.trim();
    const record = await this.consumeOtp(destination, purpose, dto.code);

    const user = record.userId
      ? await this.users.findOne({ where: { id: record.userId } })
      : null;

    if (user) {
      if (destination === user.phone) user.phoneVerified = true;
      if (destination === user.email) user.emailVerified = true;
      await this.users.save(user);
    }

    // Completing account verification signs the user straight in.
    if (purpose === OTP_PURPOSE.ACCOUNT_VERIFICATION && user) {
      if (user.status !== UserStatus.ACTIVE) {
        throw new UnauthorizedException('This account is not active');
      }
      return { message: 'Account verified', ...(await this.createSession(user)) };
    }

    return { message: 'Code verified' };
  }

  // ---------------------------------------------------------------
  // Password recovery
  // ---------------------------------------------------------------

  async forgotPassword(dto: ForgotPasswordDto) {
    const user = await this.findByIdentifier(dto.identifier);
    let code: string | undefined;

    if (user && user.status === UserStatus.ACTIVE) {
      const destination = dto.identifier.includes('@') ? user.email : user.phone;
      try {
        code = await this.issueOtp(destination, OTP_PURPOSE.PASSWORD_RESET, user.id);
      } catch (err) {
        // Swallow cooldown errors so responses can't be used to probe for accounts.
        if (!(err instanceof HttpException && err.getStatus() === HttpStatus.TOO_MANY_REQUESTS)) {
          throw err;
        }
      }
    }

    return {
      message: 'If an account matches those details, we have sent a 6-digit reset code.',
      resendAvailableIn: RESEND_COOLDOWN_SECONDS,
      ...(this.exposeDevOtp && code ? { devOtp: code } : {}),
    };
  }

  async verifyResetCode(dto: VerifyResetCodeDto) {
    const user = await this.findByIdentifier(dto.identifier);
    if (!user) throw new BadRequestException('This code has expired. Request a new one.');
    const channel: 'email' | 'phone' = dto.identifier.includes('@') ? 'email' : 'phone';
    const destination = channel === 'email' ? user.email : user.phone;

    await this.consumeOtp(destination, OTP_PURPOSE.PASSWORD_RESET, dto.code);

    const resetToken = await this.jwt.signAsync(
      { sub: user.id, type: 'reset', channel },
      { secret: this.resetSecret, expiresIn: RESET_TOKEN_TTL as never },
    );
    return { resetToken, expiresIn: RESET_TOKEN_TTL };
  }

  async resetPassword(dto: ResetPasswordDto) {
    let payload: { sub: string; type?: string; channel?: string; iat?: number };
    try {
      payload = await this.jwt.verifyAsync(dto.resetToken, { secret: this.resetSecret });
    } catch {
      throw new BadRequestException('This reset session has expired. Start again.');
    }
    if (payload.type !== 'reset') {
      throw new BadRequestException('Invalid reset session');
    }

    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new BadRequestException('Account unavailable');
    }
    // Single use: any password change at or after the token's issue second burns it.
    if (
      user.passwordChangedAt &&
      (payload.iat ?? 0) <= Math.floor(new Date(user.passwordChangedAt).getTime() / 1000)
    ) {
      throw new BadRequestException('This reset session has already been used');
    }

    user.passwordHash = await bcrypt.hash(dto.password, 12);
    user.passwordChangedAt = new Date();
    // Receiving the code proves ownership of that channel.
    if (payload.channel === 'email') user.emailVerified = true;
    if (payload.channel === 'phone') user.phoneVerified = true;
    await this.users.save(user);

    return { message: 'Password updated. You can now sign in with your new password.' };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user?.passwordHash) throw new NotFoundException('User not found');

    const valid = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!valid) throw new BadRequestException('Current password is incorrect');
    if (await bcrypt.compare(dto.newPassword, user.passwordHash)) {
      throw new BadRequestException('Choose a password you have not used before');
    }

    user.passwordHash = await bcrypt.hash(dto.newPassword, 12);
    user.passwordChangedAt = new Date();
    await this.users.save(user);

    // Older sessions are now rejected; this one gets fresh tokens.
    return { message: 'Password changed', ...(await this.signTokens(user)) };
  }

  private get resetSecret() {
    return `${this.config.get<string>('JWT_SECRET', 'dev-secret')}:password-reset`;
  }

  // ---------------------------------------------------------------
  // Tokens
  // ---------------------------------------------------------------

  async refresh(refreshToken: string) {
    let payload: { sub: string; type?: string; iat?: number };
    try {
      payload = await this.jwt.verifyAsync(refreshToken, {
        secret: this.config.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (payload.type !== 'refresh') {
      throw new UnauthorizedException('Invalid refresh token');
    }
    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Account unavailable');
    }
    if (issuedBeforePasswordChange(payload.iat, user.passwordChangedAt)) {
      throw new UnauthorizedException('Session expired. Please sign in again.');
    }
    return this.signTokens(user);
  }

  private async signTokens(user: Pick<User, 'id' | 'email' | 'phone' | 'accountType'>) {
    const payload = {
      sub: user.id,
      email: user.email,
      phone: user.phone,
      accountType: user.accountType,
    };
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(payload, {
        secret: this.config.get<string>('JWT_SECRET'),
        expiresIn: this.config.get<string>('JWT_EXPIRES_IN', '7d') as never,
      }),
      this.jwt.signAsync(
        { ...payload, type: 'refresh' },
        {
          secret: this.config.get<string>('JWT_REFRESH_SECRET'),
          expiresIn: this.config.get<string>('JWT_REFRESH_EXPIRES_IN', '30d') as never,
        },
      ),
    ]);
    return {
      accessToken,
      refreshToken,
      expiresIn: this.config.get<string>('JWT_EXPIRES_IN', '7d'),
    };
  }
}
