import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Notification, NotificationType } from '../entities';
import { CreateNotificationDto } from './dto/notifications.dto';

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
  ) {}

  async create(userId: string, dto: CreateNotificationDto) {
    return this.notifications.save(
      this.notifications.create({
        userId,
        type: dto.type ?? NotificationType.SYSTEM,
        title: dto.title,
        body: dto.body,
        data: dto.data,
      }),
    );
  }

  async list(userId: string, query: { page?: number; limit?: number; unreadOnly?: boolean }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: any = { userId };
    if (query.unreadOnly) where.readAt = null;
    const total = await this.notifications.count({ where });
    const items = await this.notifications.find({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async unreadCount(userId: string) {
    return this.notifications.count({ where: { userId, readAt: null } });
  }

  async markRead(userId: string, id: string) {
    const notification = await this.notifications.findOne({ where: { id, userId } });
    if (!notification) throw new NotFoundException('Notification not found');
    notification.readAt = new Date();
    await this.notifications.save(notification);
    return notification;
  }

  async markAllRead(userId: string) {
    await this.notifications.update({ userId, readAt: null }, { readAt: new Date() });
    return { message: 'All notifications marked as read' };
  }

  async remove(userId: string, id: string) {
    const notification = await this.notifications.findOne({ where: { id, userId } });
    if (!notification) throw new NotFoundException('Notification not found');
    await this.notifications.delete(id);
    return { message: 'Notification deleted' };
  }
}
```

Now matching service. Rewrite. Need JobsService, UsersService maybe. It uses Prisma location includes. We'll implement with repositories and query builder. Let's update module.<|end|><|start|>start<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="command">
cd backend && cat > src/matching/matching.module.ts <<'EOF'
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Job, User } from '../entities';
import { JobsModule } from '../jobs/jobs.module';
import { UsersModule } from '../users/users.module';
import { MatchingController } from './matching.controller';
import { MatchingService } from './matching.service';

@Module({
  imports: [TypeOrmModule.forFeature([Job, User]), JobsModule, UsersModule],
  controllers: [MatchingController],
  providers: [MatchingService],
  exports: [MatchingService],
})
export class MatchingModule {}
EOF
echo done