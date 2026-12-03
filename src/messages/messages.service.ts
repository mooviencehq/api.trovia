import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Job, Message, MessageThread, MessageType, User } from '../entities';
import { CreateThreadDto, SendMessageDto } from './dto/messages.dto';

const THREAD_RELATIONS = ['client', 'worker', 'job', 'job.category', 'messages'];

@Injectable()
export class MessagesService {
  constructor(
    @InjectRepository(MessageThread) private readonly threads: Repository<MessageThread>,
    @InjectRepository(Message) private readonly messages: Repository<Message>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Job) private readonly jobs: Repository<Job>,
  ) {}

  async threadsForUser(userId: string) {
    return this.threads.find({
      where: [{ clientId: userId }, { workerId: userId }],
      relations: ['client', 'worker', 'job'],
      order: { lastMessageAt: 'DESC', createdAt: 'DESC' },
    });
  }

  async createThread(userId: string, dto: CreateThreadDto) {
    let clientId = dto.clientId;
    let workerId = dto.workerId;

    if (dto.jobId) {
      const job = await this.jobs.findOne({ where: { id: dto.jobId } });
      if (!job) throw new NotFoundException('Job not found');
      clientId = clientId || job.clientId;
      workerId = workerId || userId;
    }

    if (!clientId || !workerId) {
      throw new BadRequestException('Client and worker are required');
    }

    const existing = await this.threads.findOne({
      where: { jobId: dto.jobId, clientId, workerId },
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

    if (dto.initialMessage) {
      await this.messages.save(
        this.messages.create({
          threadId: thread.id,
          senderId: userId,
          type: MessageType.TEXT,
          content: dto.initialMessage,
        }),
      );
    }

    return this.thread(thread.id, userId);
  }

  async thread(id: string, userId: string) {
    const thread = await this.threads.findOne({ where: { id }, relations: THREAD_RELATIONS });
    if (!thread) throw new NotFoundException('Thread not found');
    if (thread.clientId !== userId && thread.workerId !== userId) {
      throw new ForbiddenException('Not your thread');
    }
    return thread;
  }

  async messagesForThread(threadId: string, userId: string, query: { page?: number; limit?: number }) {
    const thread = await this.thread(threadId, userId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const total = await this.messages.count({ where: { threadId } });
    const items = await this.messages.find({
      where: { threadId },
      relations: ['sender'],
      order: { createdAt: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { thread, items, meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 } };
  }

  async sendMessage(threadId: string, senderId: string, dto: SendMessageDto) {
    const thread = await this.thread(threadId, senderId);
    const message = await this.messages.save(
      this.messages.create({
        threadId,
        senderId,
        type: dto.type ?? MessageType.TEXT,
        content: dto.content,
        mediaUrl: dto.mediaUrl,
        isEncrypted: dto.isEncrypted ?? false,
      }),
    );
    thread.lastMessageAt = new Date();
    await this.threads.save(thread);
    return this.messages.findOne({ where: { id: message.id }, relations: ['sender'] });
  }

  async markRead(threadId: string, userId: string) {
    const thread = await this.thread(threadId, userId);
    await this.messages.update({ threadId, readAt: null as any }, { readAt: new Date() });
    return { message: 'Messages marked as read' };
  }

  async unreadCount(userId: string) {
    const threads = await this.threads.find({ where: [{ clientId: userId }, { workerId: userId }] });
    const threadIds = threads.map((t) => t.id);
    if (!threadIds.length) return 0;
    return this.messages.count({
      where: threadIds.map((id) => ({ threadId: id, readAt: null })),
    } as any);
  }
}
```

Note: `this.messages.count({ where: [ ... ] })` TypeORM supports array. Fine.

Now reviews service/module. Rewrite. Need UpdateUser aggregate rating. We'll implement manual recalc. Let's update module.<|end|><|start|>start<|channel|>analysis <|constrain|>xml<|message|><rfl:parameter name="command">
cd backend && cat > src/reviews/reviews.module.ts <<'EOF'
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Job, Review, User } from '../entities';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({
  imports: [TypeOrmModule.forFeature([Review, Job, User])],
  controllers: [ReviewsController],
  providers: [ReviewsService],
  exports: [ReviewsService],
})
export class ReviewsModule {}
EOF
echo done