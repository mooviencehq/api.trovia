import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Application, AuditLog, Invoice, Job, Subscription, Transaction, User, Wallet } from '../entities';
import { NotificationsModule } from '../notifications/notifications.module';
import { MailModule } from '../mail/mail.module';
import { PaystackService } from './paystack.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PaymentsAdminService } from './payments-admin.service';
import { ClooveClient } from './providers/cloove.client';
import { ClooveAdapter } from './providers/cloove.adapter';
import { ManualAdapter, PaystackAdapter } from './providers/manual.adapter';
import { PaymentProvidersService } from './providers/payment-providers.service';

@Module({
  imports: [NotificationsModule, MailModule, TypeOrmModule.forFeature([Wallet, Transaction, Subscription, User, Job, Application, Invoice, AuditLog])],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    PaymentsAdminService,
    PaystackService,
    ClooveClient,
    ClooveAdapter,
    PaystackAdapter,
    ManualAdapter,
    PaymentProvidersService,
  ],
  exports: [PaymentsService, PaymentsAdminService, PaystackService, ClooveClient, PaymentProvidersService],
})
export class PaymentsModule {}
