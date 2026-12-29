import * as entityModule from './entities';
import { SettingsModule } from './settings/settings.module';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminModule } from './admin/admin.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ApplicationsModule } from './applications/applications.module';
import { ApprenticeshipsModule } from './apprenticeships/apprenticeships.module';
import { AuthModule } from './auth/auth.module';
import { CategoriesModule } from './categories/categories.module';
import { CvModule } from './cv/cv.module';
import { InvoicesModule } from './invoices/invoices.module';
import { BusinessPagesModule } from './business-pages/business-pages.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { ExternalJobsModule } from './external-jobs/external-jobs.module';
import { PublicModule } from './public/public.module';
import { JobsModule } from './jobs/jobs.module';
import { LocationsModule } from './locations/locations.module';
import { MatchingModule } from './matching/matching.module';
import { MessagesModule } from './messages/messages.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PaymentsModule } from './payments/payments.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReviewsModule } from './reviews/reviews.module';
import { StorageModule } from './storage/storage.module';
import { TrustModule } from './trust/trust.module';
import { UsersModule } from './users/users.module';

/** Entity classes exported from ./entities (enums are plain objects and are skipped). */
const ENTITIES = Object.values(entityModule).filter(
  (value) => typeof value === 'function',
) as Function[];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: any) => ({
        type: 'postgres',
        url: config.get('DATABASE_URL'),
        // Register every entity so relations to entities no module registers still resolve.
        entities: ENTITIES,
        autoLoadEntities: true,
        synchronize: true,
        logging: false,
      }),
      inject: [ConfigService],
    }),
    SettingsModule,
    AuthModule,
    UsersModule,
    LocationsModule,
    CategoriesModule,
    CvModule,
    InvoicesModule,
    BusinessPagesModule,
    JobsModule,
    ApplicationsModule,
    ApprenticeshipsModule,
    MatchingModule,
    MessagesModule,
    ReviewsModule,
    PaymentsModule,
    StorageModule,
    NotificationsModule,
    TrustModule,
    AdminModule,
    ExternalJobsModule,
    PublicModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
