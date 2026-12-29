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
  User,
  Wallet,
  WorkerProfile,
  WorkerSkill,
} from '../entities';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [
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
      Wallet,
    ]),
  ],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
