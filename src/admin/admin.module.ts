import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Application,
  AuditLog,
  Dispute,
  Job,
  Message,
  MessageThread,
  Report,
  Review,
  SavedSearch,
  Subscription,
  Transaction,
  User,
  VerificationBadge,
  Wallet,
} from '../entities';
import { NotificationsModule } from '../notifications/notifications.module';
import { AdminController } from './admin.controller';
import { JobsModule } from '../jobs/jobs.module';
import { PaymentsModule } from '../payments/payments.module';
import { UsersModule } from '../users/users.module';
import { AdminService } from './admin.service';

@Module({
  imports: [
    NotificationsModule,
    JobsModule,
    PaymentsModule,
    UsersModule,
    TypeOrmModule.forFeature([
      User,
      Job,
      Application,
      Transaction,
      Subscription,
      Report,
      Dispute,
      AuditLog,
      SavedSearch,
      MessageThread,
      Message,
      Review,
      VerificationBadge,
      Wallet,
    ]),
  ],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
