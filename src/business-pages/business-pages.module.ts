import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BusinessPage } from '../entities';
import { BusinessPagesController } from './business-pages.controller';
import { BusinessPagesService } from './business-pages.service';

@Module({
  imports: [TypeOrmModule.forFeature([BusinessPage])],
  controllers: [BusinessPagesController],
  providers: [BusinessPagesService],
  exports: [BusinessPagesService],
})
export class BusinessPagesModule {}