import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ApprenticeProfile,
  ClientProfile,
  PortfolioItem,
  SavedJob,
  SavedSearch,
  SavedWorker,
  Skill,
  SkillSuggestion,
  User,
  Wallet,
  WorkerProfile,
  WorkerSkill,
} from '../entities';
import { MailModule } from '../mail/mail.module';
import { ProfileRemindersService } from './profile-reminders.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [
    MailModule,
    TypeOrmModule.forFeature([
      User,
      WorkerProfile,
      ClientProfile,
      PortfolioItem,
      Skill,
      WorkerSkill,
      SavedJob,
      SavedSearch,
      SavedWorker,
      SkillSuggestion,
      Wallet,
    ]),
  ],
  controllers: [UsersController],
  providers: [UsersService, ProfileRemindersService],
  exports: [UsersService, ProfileRemindersService],
})
export class UsersModule {}
