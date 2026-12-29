import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Application, Invoice, Job, Subscription, Transaction, User, Wallet } from '../entities';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaystackService } from './paystack.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [NotificationsModule, TypeOrmModule.forFeature([Wallet, Transaction, Subscription, User, Job, Application, Invoice])],
  controllers: [PaymentsController],
  providers: [PaymentsService, PaystackService],
  exports: [PaymentsService, PaystackService],
})
export class PaymentsModule {}
