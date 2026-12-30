import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, Not, Repository } from 'typeorm';
import { AccountType, User, UserStatus } from '../entities';
import { relationsOf } from '../common/utils/relations';
import { MailService } from '../mail/mail.service';
import { SettingsService } from '../settings/settings.service';

const DAY = 24 * 60 * 60 * 1000;
const CHECK_INTERVAL_HOURS = 24;
const START_DELAY_MS = 2 * 60 * 1000;

/** Lists the details a user still needs before their account is complete. */
export function incompleteReasons(user: User): string[] {
  const reasons: string[] = [];
  if (!user.avatarUrl) reasons.push('Add a clear profile photo');
  if (!user.stateId || !user.locationVerified) reasons.push('Set and verify your location');
  const isWorker =
    user.accountType === AccountType.WORKER || user.accountType === AccountType.BOTH;
  if (isWorker) {
    const profile = user.workerProfile as any;
    if (!profile?.headline || !profile?.bio) reasons.push('Write your headline and bio');
    if (!profile?.skills?.length) reasons.push('Add the skills you offer');
  }
  return reasons;
}

/**
 * Emails active users whose account is still incomplete and asks them to update it.
 * Runs once a day in the background, and can be run on demand by an admin.
 * Each user is reminded at most once every `profiles.reminderDays` days.
 */
@Injectable()
export class ProfileRemindersService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('ProfileReminders');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly mail: MailService,
    private readonly settings: SettingsService,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap() {
    if ((this.config.get<string>('PROFILE_REMINDERS_ENABLED') || '').toLowerCase() === 'false') return;
    this.timer = setTimeout(() => {
      void this.runDaily();
    }, START_DELAY_MS);
    // Do not keep the process alive for the reminder timer.
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async runDaily() {
    try {
      await this.sendReminders();
    } catch (err) {
      this.logger.error(`Profile reminder run failed: ${(err as Error).message}`);
    }
    this.timer = setTimeout(() => {
      void this.runDaily();
    }, CHECK_INTERVAL_HOURS * 60 * 60 * 1000);
    this.timer.unref?.();
  }

  /** Sends reminders now. Returns how many emails were sent. */
  async sendReminders(opts: { force?: boolean } = {}) {
    const days = Number(await this.settings.get('profiles.reminderDays')) || 7;
    const cutoff = new Date(Date.now() - days * DAY);
    const where = opts.force
      ? { status: UserStatus.ACTIVE, accountType: Not(AccountType.ADMIN), email: Not(IsNull()) }
      : [
          { status: UserStatus.ACTIVE, accountType: Not(AccountType.ADMIN), email: Not(IsNull()), profileReminderSentAt: IsNull() },
          { status: UserStatus.ACTIVE, accountType: Not(AccountType.ADMIN), email: Not(IsNull()), profileReminderSentAt: LessThan(cutoff) },
        ];
    const users = await this.users.find({
      where,
      relations: relationsOf(['workerProfile', 'workerProfile.skills']),
      take: 500,
      order: { createdAt: 'ASC' },
    });

    let sent = 0;
    for (const user of users) {
      if (!user.email) continue;
      const reasons = incompleteReasons(user);
      if (!reasons.length) continue;
      await this.mail.sendProfileReminder(user.email, { name: user.fullName?.split(' ')[0], reasons });
      user.profileReminderSentAt = new Date();
      await this.users.save(user);
      sent += 1;
    }
    if (sent) this.logger.log(`Sent ${sent} account update reminder email(s)`);
    return { checked: users.length, sent };
  }
}
