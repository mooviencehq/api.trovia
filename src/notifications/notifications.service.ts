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

  async list(
    userId: string,
    queryOrPage: { page?: number; limit?: number; unreadOnly?: boolean } | number = {},
    limitArg?: number,
  ) {
    const query =
      typeof queryOrPage === 'number'
        ? { page: queryOrPage, limit: limitArg }
        : queryOrPage;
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
