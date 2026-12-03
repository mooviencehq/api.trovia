import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ClientProfile,
  PortfolioItem,
  SavedJob,
  SavedSearch,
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
      Wallet,
    ]),
  ],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
