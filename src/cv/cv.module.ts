import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CvTemplate, Resume } from '../entities';
import { CvController } from './cv.controller';
import { CvService } from './cv.service';

@Module({
  imports: [TypeOrmModule.forFeature([CvTemplate, Resume])],
  controllers: [CvController],
  providers: [CvService],
  exports: [CvService],
})
export class CvModule {}
