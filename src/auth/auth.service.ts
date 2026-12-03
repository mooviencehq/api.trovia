import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { AccountType, Otp, User, UserStatus } from '../entities';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { randomInt } from 'crypto';
import {
  LoginDto,
  RegisterDto,
  RequestOtpDto,
  VerifyOtpDto,
} from './dto/auth.dto';

const USER_RELATIONS = [
  'workerProfile',
  'clientProfile',
  'badges',
  'wallet',
  'state',
  'lga',
  'ward',
  'community',
];

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Otp) private readonly otps: Repository<Otp>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto) {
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

    if (dto.communityId) {
      // basic existence check done by relation; optional
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const wantsWorker =
      dto.accountType === AccountType.WORKER || dto.accountType === AccountType.BOTH;
    const wantsClient =
      dto.accountType === AccountType.CLIENT || dto.accountType === AccountType.BOTH;

    const user = this.users.create({
      fullName: dto.fullName,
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
      locationVerified: Boolean(dto.communityId && dto.latitude && dto.longitude),
      locationVerifiedAt:
        dto.communityId && dto.latitude && dto.longitude ? new Date() : null,
      workerProfile: wantsWorker ? ({} as any) : undefined,
      clientProfile: wantsClient ? ({} as any) : undefined,
      wallet: {} as any,
    });

    await this.users.save(user);

    const destination = dto.phone || dto.email;
    const otp = await this.issueOtp(destination as string, 'PHONE_VERIFICATION', user.id);
    const tokens = await this.signTokens(user);

    const profile = await this.me(user.id);
    return {
      user: profile,
      ...tokens,
      message: 'Account created. Verify your phone/email with the OTP sent.',
      ...(this.config.get('NODE_ENV') !== 'production' ? { devOtp: otp } : {}),
    };
  }

  async login(dto: LoginDto) {
    const identifier = dto.identifier.trim();
    const user = await this.users.findOne({
      where: [
        { email: identifier.toLowerCase() },
        { phone: identifier },
      ],
    });
    if (!user?.passwordHash) {
      throw new UnauthorizedException('Invalid credentials');
    }
    if (user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('This account is not active');
    }
    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    const tokens = await this.signTokens(user);
    const profile = await this.me(user.id);
    return { ...tokens, user: profile };
  }

  async me(userId: string) {
    const user = await this.users.findOne({
      where: { id: userId },
      relations: USER_RELATIONS,
    });
    if (!user) throw new NotFoundException('User not found');
    const { passwordHash, twoFactorSecret, ...safe } = user as any;
    return safe;
  }

  async issueOtp(destination: string, purpose: string, userId?: string) {
    const code = String(randomInt(100000, 999999));
    const codeHash = await bcrypt.hash(code, 10);
    const ttl = this.config.get<number>('OTP_TTL_MINUTES', 10);
    await this.otps.save(
      this.otps.create({
        destination,
        codeHash,
        purpose,
        userId,
        expiresAt: new Date(Date.now() + ttl * 60 * 1000),
      }),
    );
    return code;
  }

  async requestOtp(dto: RequestOtpDto) {
    const code = await this.issueOtp(
      dto.destination,
      dto.purpose || 'PHONE_VERIFICATION',
    );
    return {
      message: 'OTP sent',
      ...(this.config.get('NODE_ENV') !== 'production' ? { devOtp: code } : {}),
    };
  }

  async verifyOtp(dto: VerifyOtpDto) {
    const purpose = dto.purpose || 'PHONE_VERIFICATION';
    const record = await this.otps.findOne({
      where: {
        destination: dto.destination,
        purpose,
        consumedAt: null as any,
      },
      order: { createdAt: 'DESC' },
    });
    if (!record || record.expiresAt < new Date()) {
      throw new BadRequestException('OTP expired or not found');
    }
    const valid = await bcrypt.compare(dto.code, record.codeHash);
    if (!valid) throw new BadRequestException('Invalid OTP');

    record.consumedAt = new Date();
    await this.otps.save(record);

    if (record.userId) {
      const user = await this.users.findOne({ where: { id: record.userId } });
      if (user) {
        if (dto.destination === user.phone) user.phoneVerified = true;
        else user.emailVerified = true;
        await this.users.save(user);
      }
    }

    return { message: 'OTP verified' };
  }

  async refresh(refreshToken: string) {
    let payload: { sub: string; type?: string };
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
          expiresIn: this.config.get<string>(
            'JWT_REFRESH_EXPIRES_IN',
            '30d',
          ) as never,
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
```

Need import Otp entity in auth.service. Add to entities import. Also AuthModule forFeature includes Otp etc. Already. JwtStrategy uses PrismaService; rewrite to TypeORM repository. Let's update jwt.strategy.ts.<|end|><|start|>start<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="command">
cd backend && cat > src/auth/jwt.strategy.ts <<'EOF'
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { PassportStrategy } from '@nestjs/passport';
import { User, UserStatus } from '../entities';
import { Repository } from 'typeorm';
import { ExtractJwt, Strategy } from 'passport-jwt';

type JwtPayload = {
  sub: string;
  email?: string | null;
  phone?: string | null;
  accountType: string;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_SECRET', 'dev-secret'),
    });
  }

  async validate(payload: JwtPayload) {
    const user = await this.users.findOne({
      where: { id: payload.sub },
      select: ['id', 'email', 'phone', 'fullName', 'accountType', 'status'],
    });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Account unavailable');
    }
    return {
      id: user.id,
      email: user.email,
      phone: user.phone,
      fullName: user.fullName,
      accountType: user.accountType,
    };
  }
}
EOF
echo done