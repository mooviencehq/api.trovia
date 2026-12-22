import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { Job, Message, MessageThread, MessageType, NotificationType, User } from '../entities';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateThreadDto, SendMessageDto } from './dto/messages.dto';
import { relationsOf } from '../common/utils/relations';

const THREAD_RELATIONS = ['client', 'worker', 'job', 'job.category'];

@Injectable()
export class MessagesService {
  constructor(
    @InjectRepository(MessageThread) private readonly threads: Repository<MessageThread>,
    @InjectRepository(Message) private readonly messages: Repository<Message>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
    private readonly notifications: NotificationsService,
  ) {}

  listThreads(userId: string) {
    return this.threadsForUser(userId);
  }

  getThread(userId: string, threadId: string, page = 1, limit = 30) {
    return this.messagesForThread(threadId, userId, { page, limit });
  }

  send(userId: string, dto: SendMessageDto) {
    return this.sendMessage(dto.threadId, userId, dto);
  }

  /** My conversations with the other person, the last message and how many are unread. */
  async threadsForUser(userId: string) {
    const threads = await this.threads.find({
      where: [{ clientId: userId }, { workerId: userId }],
      relations: relationsOf(['client', 'worker', 'job']),
      order: { lastMessageAt: 'DESC', createdAt: 'DESC' },
    });
    if (!threads.length) return [];
    const ids = threads.map((t) => t.id);
    const lastMessages = await this.messages
      .createQueryBuilder('m')
      .distinctOn(['m.threadId'])
      .where('m.threadId IN (:...ids)', { ids })
      .orderBy('m.threadId')
      .addOrderBy('m.createdAt', 'DESC')
      .getMany();
    const unread = await this.messages
      .createQueryBuilder('m')
      .select('m.threadId', 'threadId')
      .addSelect('COUNT(m.id)', 'count')
      .where('m.threadId IN (:...ids)', { ids })
      .andWhere('m.readAt IS NULL')
      .andWhere('m.senderId != :userId', { userId })
      .groupBy('m.threadId')
      .getRawMany();
    return threads.map((t) => ({
      ...t,
      lastMessage: lastMessages.find((m) => m.threadId === t.id) ?? null,
      unreadCount: Number(unread.find((u) => u.threadId === t.id)?.count ?? 0),
    }));
  }

  async createThread(userId: string, dto: CreateThreadDto) {
    let clientId = dto.clientId;
    let workerId = dto.workerId;

    if (dto.jobId) {
      const job = await this.jobs.findOne({ where: { id: dto.jobId } });
      if (!job) throw new NotFoundException('Job not found');
      clientId = clientId || job.clientId;
    }
    // Whoever starts the chat is one side of it: a worker messaging a client, or a client messaging a pro.
    if (workerId && workerId !== userId) clientId = clientId || userId;
    else workerId = workerId || userId;

    if (!clientId || !workerId) throw new BadRequestException('Client and worker are required');
    if (clientId === workerId) throw new BadRequestException('You cannot message yourself');
    if (userId !== clientId && userId !== workerId) throw new ForbiddenException('You can only start your own conversations');

    const existing = await this.threads.findOne({
      where: { jobId: dto.jobId ? dto.jobId : IsNull(), clientId, workerId },
    });
    if (existing) return this.thread(existing.id, userId);

    const thread = await this.threads.save(
      this.threads.create({
        jobId: dto.jobId,
        clientId,
        workerId,
        lastMessageAt: new Date(),
      }),
    );

    if (dto.initialMessage?.trim()) {
      await this.sendMessage(thread.id, userId, { threadId: thread.id, content: dto.initialMessage.trim() } as SendMessageDto);
    }

    return this.thread(thread.id, userId);
  }

  async thread(id: string, userId: string) {
    const thread = await this.threads.findOne({ where: { id }, relations: relationsOf(THREAD_RELATIONS) });
    if (!thread) throw new NotFoundException('Thread not found');
    if (thread.clientId !== userId && thread.workerId !== userId) {
      throw new ForbiddenException('Not your thread');
    }
    return thread;
  }

  /** The latest messages (oldest first for display); reading the thread marks them read. */
  async messagesForThread(threadId: string, userId: string, query: { page?: number; limit?: number }) {
    const thread = await this.thread(threadId, userId);
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
    const [latest, total] = await this.messages.findAndCount({
      where: { threadId },
      relations: relationsOf(['sender']),
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    await this.messages.update({ threadId, readAt: IsNull(), senderId: Not(userId) }, { readAt: new Date() });
    return { thread, items: latest.reverse(), meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async sendMessage(threadId: string, senderId: string, dto: SendMessageDto) {
    const thread = await this.thread(threadId, senderId);
    if (!dto.content?.trim() && !dto.mediaUrl) throw new BadRequestException('Write a message or attach a file');
    const message = await this.messages.save(
      this.messages.create({
        threadId,
        senderId,
        type: dto.type ?? (dto.mediaUrl ? MessageType.IMAGE : MessageType.TEXT),
        content: dto.content?.trim(),
        mediaUrl: dto.mediaUrl,
        isEncrypted: dto.isEncrypted ?? false,
      }),
    );
    thread.lastMessageAt = new Date();
    await this.threads.save(thread);
    const recipientId = senderId === thread.clientId ? thread.workerId : thread.clientId;
    const sender = thread.clientId === senderId ? thread.client : thread.worker;
    await this.notifications.create(recipientId, {
      type: NotificationType.MESSAGE,
      title: `New message from ${sender?.fullName ?? 'someone'}`,
      body: (dto.content ?? 'Sent an attachment').slice(0, 140),
      data: { threadId },
    });
    return this.messages.findOne({ where: { id: message.id }, relations: relationsOf(['sender']) });
  }

  async markRead(threadId: string, userId: string) {
    const thread = await this.thread(threadId, userId);
    // Only messages sent to this user become read; their own stay unread for the other party.
    await this.messages.update({ threadId, readAt: IsNull(), senderId: Not(userId) }, { readAt: new Date() });
    return { message: 'Messages marked as read' };
  }

  async unreadCount(userId: string) {
    const threads = await this.threads.find({ where: [{ clientId: userId }, { workerId: userId }] });
    const threadIds = threads.map((t) => t.id);
    if (!threadIds.length) return 0;
    return this.messages.count({
      where: { threadId: In(threadIds), readAt: IsNull(), senderId: Not(userId) },
    });
  }
}
