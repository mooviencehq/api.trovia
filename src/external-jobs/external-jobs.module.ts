import { Module } from '@nestjs/common';
import { ExternalJobsController } from './external-jobs.controller';
import { ExternalJobsService } from './external-jobs.service';

@Module({
  controllers: [ExternalJobsController],
  providers: [ExternalJobsService],
})
export class ExternalJobsModule {}
