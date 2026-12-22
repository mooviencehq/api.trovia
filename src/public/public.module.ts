import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Job, Review, User } from '../entities';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, Job, Review])],
  controllers: [PublicController],
  providers: [PublicService],
})
export class PublicModule {}
