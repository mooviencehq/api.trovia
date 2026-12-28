/**
 * Creates an admin account, or promotes an existing account to admin.
 * Admins cannot sign up through the app, so this is the only way to make one.
 *
 *   pnpm admin:create --email you@company.com --password 'S3curePass' --name "Ada Obi"
 *
 * Reads DATABASE_URL from .env. The account is marked verified and active.
 */
import 'dotenv/config';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { AccountType, UserStatus } from '../src/entities/enums';
import * as entityModule from '../src/entities';
import { User } from '../src/entities/user.entity';

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = arg('email')?.trim().toLowerCase();
  const password = arg('password');
  const fullName = arg('name') ?? 'Trovia Admin';
  if (!email || !password) {
    throw new Error("Usage: pnpm admin:create --email you@company.com --password 'S3curePass' [--name \"Full Name\"]");
  }
  if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(password)) {
    throw new Error('Password needs at least 8 characters with a letter and a number');
  }

  const db = new DataSource({
    type: 'postgres',
    url: process.env.DATABASE_URL,
    entities: Object.values(entityModule).filter((v) => typeof v === 'function') as Function[],
    synchronize: true,
  });
  await db.initialize();
  try {
    const users = db.getRepository(User);
    const passwordHash = await bcrypt.hash(password, 12);
    const existing = await users.findOne({ where: { email } });
    if (existing) {
      existing.accountType = AccountType.ADMIN;
      existing.status = UserStatus.ACTIVE;
      existing.emailVerified = true;
      existing.passwordHash = passwordHash;
      existing.passwordChangedAt = new Date();
      await users.save(existing);
      console.log(`Promoted ${email} to admin and set the new password.`);
    } else {
      await users.save(
        users.create({
          email,
          fullName,
          passwordHash,
          accountType: AccountType.ADMIN,
          status: UserStatus.ACTIVE,
          emailVerified: true,
        }),
      );
      console.log(`Created admin ${email}.`);
    }
  } finally {
    await db.destroy();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
