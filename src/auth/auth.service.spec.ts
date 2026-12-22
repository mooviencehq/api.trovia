// @nestjs/typeorm ships as ESM, which jest's CommonJS runtime can't load; only the decorator is needed.
jest.mock('@nestjs/typeorm', () => ({ InjectRepository: () => () => undefined }));

import { HttpException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { FindOperator } from 'typeorm';
import { randomUUID } from 'crypto';
import { AccountType, UserStatus } from '../entities';
import { AuthService, homePathFor, issuedBeforePasswordChange } from './auth.service';

/** Minimal in-memory stand-in for a TypeORM repository. */
function memoryRepo<T extends { id?: string }>(defaults: Partial<T> = {}) {
  const rows: T[] = [];
  const match = (row: any, where: any) =>
    Object.entries(where).every(([k, v]) =>
      v instanceof FindOperator && v.type === 'isNull' ? row[k] == null : row[k] === v,
    );
  const find = (where: any) =>
    (Array.isArray(where) ? where : [where]).length === 0
      ? []
      : rows.filter((r) => (Array.isArray(where) ? where : [where]).some((w) => match(r, w)));
  return {
    rows,
    create: (data: Partial<T>) => ({ ...defaults, ...data }) as T,
    save: async (entity: T) => {
      if (!entity.id) {
        entity.id = randomUUID();
        (entity as any).createdAt = (entity as any).createdAt ?? new Date();
        rows.push(entity);
      }
      return entity;
    },
    findOne: async ({ where, order }: any) => {
      const found = find(where);
      if (order?.createdAt === 'DESC') found.sort((a: any, b: any) => b.createdAt - a.createdAt);
      return found[0] ?? null;
    },
    update: async (where: any, patch: Partial<T>) => {
      find(where).forEach((r) => Object.assign(r, patch));
    },
  };
}

function setup() {
  const users = memoryRepo<any>({
    status: UserStatus.ACTIVE,
    emailVerified: false,
    phoneVerified: false,
    passwordChangedAt: null,
  });
  const otps = memoryRepo<any>({ attempts: 0, consumedAt: null });
  const env: Record<string, any> = {
    JWT_SECRET: 'test-secret',
    JWT_REFRESH_SECRET: 'test-refresh',
    NODE_ENV: 'test',
  };
  const config = { get: (k: string, d?: any) => env[k] ?? d } as any;
  const sent: { destination: string; code: string; purpose: string }[] = [];
  const mail = { sendOtp: async (destination: string, code: string, purpose: string) => { sent.push({ destination, code, purpose }); } } as any;
  const service = new AuthService(users as any, otps as any, new JwtService({}), config, mail);
  // `me` loads relations from the DB; return the stored row instead.
  jest.spyOn(service, 'me').mockImplementation(async (id: string) => {
    const { passwordHash, ...rest } = users.rows.find((u) => u.id === id);
    return rest;
  });
  /** Ages every stored OTP so the resend cooldown has passed. */
  const ageOtps = () =>
    otps.rows.forEach((o) => {
      o.createdAt = new Date(o.createdAt.getTime() - 120_000);
      o.expiresAt = new Date(new Date(o.expiresAt).getTime() - 120_000);
    });
  return { service, users, otps, sent, ageOtps };
}

const base = { fullName: 'Ada Obi', email: 'Ada@Example.com', password: 'Passw0rd!', accountType: AccountType.CLIENT };

describe('AuthService', () => {
  jest.setTimeout(30_000);

  it('routes each actor to its own dashboard', () => {
    expect(homePathFor(AccountType.ADMIN)).toBe('/admin/overview');
    expect(homePathFor(AccountType.CLIENT)).toBe('/client/overview');
    expect(homePathFor(AccountType.WORKER)).toBe('/dashboard/overview');
    expect(homePathFor(AccountType.BOTH)).toBe('/dashboard/overview');
  });

  it('register sends a code and returns no tokens', async () => {
    const { service, sent } = setup();
    const res: any = await service.register(base as any);
    expect(res.requiresVerification).toBe(true);
    expect(res.accessToken).toBeUndefined();
    expect(res.destination).toBe('ada@example.com');
    expect(res.maskedDestination).toBe('ad***@example.com');
    expect(sent).toHaveLength(1);
    expect(sent[0].purpose).toBe('ACCOUNT_VERIFICATION');
    expect(res.devOtp).toBe(sent[0].code);
  });

  it('rejects duplicate accounts', async () => {
    const { service } = setup();
    await service.register(base as any);
    await expect(service.register(base as any)).rejects.toThrow(/already exists/);
  });

  it('verifying the code signs the user in with a role redirect', async () => {
    const { service, sent, users } = setup();
    await service.register(base as any);
    const res: any = await service.verifyOtp({ destination: 'ada@example.com', code: sent[0].code });
    expect(res.accessToken).toBeDefined();
    expect(res.refreshToken).toBeDefined();
    expect(res.redirectTo).toBe('/client/overview');
    expect(users.rows[0].emailVerified).toBe(true);
  });

  it('a code cannot be used twice', async () => {
    const { service, sent } = setup();
    await service.register(base as any);
    await service.verifyOtp({ destination: 'ada@example.com', code: sent[0].code });
    await expect(service.verifyOtp({ destination: 'ada@example.com', code: sent[0].code })).rejects.toThrow(/expired/);
  });

  it('counts wrong attempts and burns the code after five', async () => {
    const { service, sent } = setup();
    await service.register(base as any);
    const wrong = sent[0].code === '000000' ? '111111' : '000000';
    for (let left = 4; left >= 1; left--) {
      await expect(service.verifyOtp({ destination: 'ada@example.com', code: wrong })).rejects.toThrow(`${left} attempt`);
    }
    await expect(service.verifyOtp({ destination: 'ada@example.com', code: wrong })).rejects.toThrow(/Too many/);
    await expect(service.verifyOtp({ destination: 'ada@example.com', code: sent[0].code })).rejects.toThrow(/Too many/);
  });

  it('enforces a resend cooldown and invalidates the previous code', async () => {
    const { service, sent, ageOtps } = setup();
    await service.register(base as any);
    await expect(service.resendOtp({ destination: 'ada@example.com' })).rejects.toBeInstanceOf(HttpException);
    ageOtps();
    await service.resendOtp({ destination: 'ada@example.com' });
    expect(sent).toHaveLength(2);
    await expect(service.verifyOtp({ destination: 'ada@example.com', code: sent[0].code })).rejects.toThrow();
    const res: any = await service.verifyOtp({ destination: 'ada@example.com', code: sent[1].code });
    expect(res.accessToken).toBeDefined();
  });

  it('unverified login gets a challenge instead of tokens; verified login gets tokens', async () => {
    const { service, sent, ageOtps } = setup();
    await service.register({ ...base, accountType: AccountType.WORKER } as any);
    ageOtps();
    const challenge: any = await service.login({ identifier: 'ada@example.com', password: base.password });
    expect(challenge.requiresVerification).toBe(true);
    expect(challenge.accessToken).toBeUndefined();
    await service.verifyOtp({ destination: 'ada@example.com', code: sent[sent.length - 1].code });
    const session: any = await service.login({ identifier: 'ADA@example.com', password: base.password });
    expect(session.accessToken).toBeDefined();
    expect(session.redirectTo).toBe('/dashboard/overview');
  });

  it('wrong password and suspended accounts are refused', async () => {
    const { service, users } = setup();
    await service.register(base as any);
    await expect(service.login({ identifier: 'ada@example.com', password: 'nope' })).rejects.toThrow(/Incorrect/);
    users.rows[0].status = UserStatus.SUSPENDED;
    await expect(service.login({ identifier: 'ada@example.com', password: base.password })).rejects.toThrow(/suspended/);
  });

  it('forgot password does not reveal whether an account exists', async () => {
    const { service, sent } = setup();
    const res: any = await service.forgotPassword({ identifier: 'ghost@example.com' });
    expect(res.message).toMatch(/If an account/);
    expect(sent).toHaveLength(0);
  });

  it('full reset flow: code → reset token → new password, single use, old sessions revoked', async () => {
    const { service, sent, users, ageOtps } = setup();
    await service.register(base as any);
    await service.verifyOtp({ destination: 'ada@example.com', code: sent[0].code });
    const oldSession: any = await service.login({ identifier: 'ada@example.com', password: base.password });
    ageOtps();

    await service.forgotPassword({ identifier: 'ada@example.com' });
    const resetCode = sent[sent.length - 1];
    expect(resetCode.purpose).toBe('PASSWORD_RESET');

    // Make sure the reset token's issue second is after the old session's.
    await new Promise((r) => setTimeout(r, 1100));
    const { resetToken } = await service.verifyResetCode({ identifier: 'ada@example.com', code: resetCode.code });
    await service.resetPassword({ resetToken, password: 'N3wPassword' });
    await expect(service.resetPassword({ resetToken, password: 'An0therOne' })).rejects.toThrow(/already been used/);

    await expect(service.login({ identifier: 'ada@example.com', password: base.password })).rejects.toThrow();
    const fresh: any = await service.login({ identifier: 'ada@example.com', password: 'N3wPassword' });
    expect(fresh.accessToken).toBeDefined();

    // Refresh tokens issued before the reset no longer work.
    await expect(service.refresh(oldSession.refreshToken)).rejects.toThrow(/Session expired/);
    expect(issuedBeforePasswordChange(Math.floor(Date.now() / 1000) - 5, users.rows[0].passwordChangedAt)).toBe(true);
  });

  it('change password requires the current password and returns fresh tokens', async () => {
    const { service, sent, users } = setup();
    await service.register(base as any);
    await service.verifyOtp({ destination: 'ada@example.com', code: sent[0].code });
    const id = users.rows[0].id;
    await expect(service.changePassword(id, { currentPassword: 'wrong', newPassword: 'N3wPassword' })).rejects.toThrow(/incorrect/);
    await expect(service.changePassword(id, { currentPassword: base.password, newPassword: base.password })).rejects.toThrow(/not used before/);
    const res: any = await service.changePassword(id, { currentPassword: base.password, newPassword: 'N3wPassword' });
    expect(res.accessToken).toBeDefined();
    const refreshed = await service.refresh(res.refreshToken);
    expect(refreshed.accessToken).toBeDefined();
  });
});
