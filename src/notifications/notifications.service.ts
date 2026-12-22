import { Injectable, Optional, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { SettingsService } from '../settings/settings.service';
import { AccountType, Notification, NotificationType, User, UserStatus } from '../entities';
import { CreateNotificationDto } from './dto/notifications.dto';

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
    @Optional() private readonly settings?: SettingsService,
  ) {}

  /** Creates an in-app notification unless the user has switched that type off. */
  async create(userId: string, dto: CreateNotificationDto) {
    const type = dto.type ?? NotificationType.SYSTEM;
    if (type !== NotificationType.SYSTEM) {
      const user = await this.notifications.manager.findOne(User, {
        where: { id: userId },
        select: { id: true, notificationPreferences: true },
      });
      const own = user?.notificationPreferences?.[type];
      // A person's own choice wins; otherwise the platform default an admin set applies.
      if (own === false) return null;
      if (own === undefined && this.settings) {
        const defaults = await this.settings.get('notifications.defaults');
        if (defaults?.[type] === false) return null;
      }
    }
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
    if (query.unreadOnly) where.readAt = IsNull();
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
    return this.notifications.count({ where: { userId, readAt: IsNull() } });
  }

  async markRead(userId: string, id: string) {
    const notification = await this.notifications.findOne({ where: { id, userId } });
    if (!notification) throw new NotFoundException('Notification not found');
    notification.readAt = new Date();
    await this.notifications.save(notification);
    return notification;
  }

  async markAllRead(userId: string) {
    await this.notifications.update({ userId, readAt: IsNull() }, { readAt: new Date() });
    return { message: 'All notifications marked as read' };
  }

  async remove(userId: string, id: string) {
    const notification = await this.notifications.findOne({ where: { id, userId } });
    if (!notification) throw new NotFoundException('Notification not found');
    await this.notifications.delete(id);
    return { message: 'Notification deleted' };
  }

  /**
   * Sends one notification to every active user in the audience. Used for admin announcements;
   * people who switched the type off are skipped. Returns how many were sent.
   */
  async broadcast(
    audience: 'ALL' | 'WORKERS' | 'CLIENTS' | 'ADMINS',
    dto: { title: string; body?: string; type?: NotificationType; data?: Record<string, unknown> },
  ) {
    const types: Record<string, AccountType[]> = {
      ALL: [AccountType.WORKER, AccountType.CLIENT, AccountType.BOTH, AccountType.ADMIN],
      WORKERS: [AccountType.WORKER, AccountType.BOTH],
      CLIENTS: [AccountType.CLIENT, AccountType.BOTH],
      ADMINS: [AccountType.ADMIN],
    };
    const type = dto.type ?? NotificationType.SYSTEM;
    const users = await this.notifications.manager.find(User, {
      where: { accountType: In(types[audience] ?? types.ALL), status: UserStatus.ACTIVE },
      select: { id: true, notificationPreferences: true },
    });
    const recipients = users.filter((u) => type === NotificationType.SYSTEM || u.notificationPreferences?.[type] !== false);
    for (let i = 0; i < recipients.length; i += 500) {
      await this.notifications.insert(
        recipients.slice(i, i + 500).map((u) => ({ userId: u.id, type, title: dto.title, body: dto.body, data: dto.data })) as any,
      );
    }
    return recipients.length;
  }
}
