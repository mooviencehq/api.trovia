import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog, ExternalFeed, Job } from '../entities';
import { ExternalJobsController } from './external-jobs.controller';
import { ExternalJobsService } from './external-jobs.service';

@Module({
  imports: [TypeOrmModule.forFeature([ExternalFeed, Job, AuditLog])],
  controllers: [ExternalJobsController],
  providers: [ExternalJobsService],
})
export class ExternalJobsModule {}
