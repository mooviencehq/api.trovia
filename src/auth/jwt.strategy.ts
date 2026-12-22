import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Repository } from 'typeorm';
import { User, UserStatus } from '../entities';
import { issuedBeforePasswordChange } from './auth.service';

type JwtPayload = {
  sub: string;
  email?: string | null;
  phone?: string | null;
  accountType: string;
  type?: string;
  iat?: number;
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
    // Refresh tokens are signed with a different secret, but be explicit anyway.
    if (payload.type === 'refresh' || payload.type === 'reset') {
      throw new UnauthorizedException('Invalid access token');
    }
    const user = await this.users.findOne({
      where: { id: payload.sub },
      select: { id: true, email: true, phone: true, fullName: true, accountType: true, status: true, passwordChangedAt: true },
    });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Account unavailable');
    }
    if (issuedBeforePasswordChange(payload.iat, user.passwordChangedAt)) {
      throw new UnauthorizedException('Session expired. Please sign in again.');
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
