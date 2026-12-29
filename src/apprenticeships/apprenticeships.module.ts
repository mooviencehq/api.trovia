import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ApprenticePaymentPlan,
  Apprenticeship,
  ApprenticeshipProgress,
  ApprenticeshipRequest,
  Invoice,
  User,
  WorkerProfile,
} from '../entities';
import { NotificationsModule } from '../notifications/notifications.module';
import { ApprenticeshipsController } from './apprenticeships.controller';
import { ApprenticeshipsService } from './apprenticeships.service';

@Module({
  imports: [
    NotificationsModule,
    TypeOrmModule.forFeature([
      ApprenticePaymentPlan,
      ApprenticeshipRequest,
      Apprenticeship,
      ApprenticeshipProgress,
      Invoice,
      User,
      WorkerProfile,
    ]),
  ],
  controllers: [ApprenticeshipsController],
  providers: [ApprenticeshipsService],
  exports: [ApprenticeshipsService],
})
export class ApprenticeshipsModule {}
