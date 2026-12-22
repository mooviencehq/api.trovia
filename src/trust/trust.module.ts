import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog, Dispute, Job, Report, User, VerificationBadge } from '../entities';
import { NotificationsModule } from '../notifications/notifications.module';
import { TrustController } from './trust.controller';
import { TrustService } from './trust.service';

@Module({
  imports: [
    NotificationsModule,
    TypeOrmModule.forFeature([Report, Dispute, AuditLog, User, Job, VerificationBadge]),
  ],
  controllers: [TrustController],
  providers: [TrustService],
  exports: [TrustService],
})
export class TrustModule {}
