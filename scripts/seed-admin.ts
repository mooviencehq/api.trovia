/**
 * Seeds a default admin account on first deploy.
 *
 *   yarn seed:admin
 *
 * Credentials come from the environment (ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME).
 * Defaults to admin@trovia.com / Password123! when not set, so the platform is
 * usable right after deploy. Change them with env vars before the first deploy,
 * or change the password from the admin dashboard afterwards.
 *
 * Safe to run again: if an account with that email already exists it is left as
 * is (its password is not overwritten).
 */
import 'dotenv/config';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { AccountType, UserStatus } from '../src/entities/enums';
import * as entityModule from '../src/entities';
import { User } from '../src/entities/user.entity';

async function main() {
  const email = (process.env.ADMIN_EMAIL || 'admin@trovia.com').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || 'Password123!';
  const fullName = process.env.ADMIN_NAME || 'Trovia Admin';

  if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(password)) {
    console.log('Admin seed skipped: ADMIN_PASSWORD must be at least 8 characters with a letter and a number.');
    return;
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
    const existing = await users.findOne({ where: { email } });
    if (existing) {
      console.log(`Admin account ${email} already exists; skipping seed.`);
      return;
    }
    const passwordHash = await bcrypt.hash(password, 12);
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
    console.log(`Seeded admin account ${email}.`);
    if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
      console.log('WARNING: default admin credentials are in use. Change ADMIN_EMAIL/ADMIN_PASSWORD or the password after first sign-in.');
    }
  } finally {
    await db.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
