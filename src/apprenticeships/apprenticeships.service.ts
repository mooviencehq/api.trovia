import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  AccountType,
  ApprenticePaymentPlan,
  Apprenticeship,
  ApprenticeshipProgress,
  ApprenticeshipRequest,
  ApprenticeshipRequestStatus,
  ApprenticeshipStatus,
  Invoice,
  NotificationType,
  User,
  WorkerProfile,
} from '../entities';
import { NotificationsService } from '../notifications/notifications.service';
import { relationsOf } from '../common/utils/relations';
import {
  CreateApprenticePaymentPlanDto,
  CreateApprenticeshipRequestDto,
  UpdateApprenticeSettingsDto,
  UpdateApprenticeshipRequestStatusDto,
} from './dto/apprenticeships.dto';

@Injectable()
export class ApprenticeshipsService {
  constructor(
    @InjectRepository(ApprenticePaymentPlan) private readonly plans: Repository<ApprenticePaymentPlan>,
    @InjectRepository(ApprenticeshipRequest) private readonly requests: Repository<ApprenticeshipRequest>,
    @InjectRepository(Apprenticeship) private readonly contracts: Repository<Apprenticeship>,
    @InjectRepository(ApprenticeshipProgress) private readonly progressRepo: Repository<ApprenticeshipProgress>,
    @InjectRepository(Invoice) private readonly invoices: Repository<Invoice>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(WorkerProfile) private readonly workerProfiles: Repository<WorkerProfile>,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------- Artisan settings ----------
  async getSettings(artisanId: string) {
    const profile = await this.ensureWorkerProfile(artisanId);
    const plans = await this.plans.find({ where: { artisanId }, order: { createdAt: 'DESC' } });
    return {
      acceptsApprentices: profile.acceptsApprentices,
      apprenticePeriods: profile.apprenticePeriods ?? [],
      paymentPlans: plans,
    };
  }

  async updateSettings(artisanId: string, dto: UpdateApprenticeSettingsDto) {
    const profile = await this.ensureWorkerProfile(artisanId);
    if (dto.acceptsApprentices !== undefined) profile.acceptsApprentices = dto.acceptsApprentices;
    if (dto.apprenticePeriods !== undefined) profile.apprenticePeriods = dto.apprenticePeriods;
    await this.workerProfiles.save(profile);
    return this.getSettings(artisanId);
  }

  // ---------- Payment plans ----------
  async createPaymentPlan(artisanId: string, dto: CreateApprenticePaymentPlanDto) {
    const plan = this.plans.create({
      artisanId,
      totalAmount: dto.totalAmount,
      currency: dto.currency ?? 'NGN',
      installments: dto.installments ?? 1,
      schedule: dto.schedule ?? 'monthly',
      note: dto.note,
    });
    return this.plans.save(plan);
  }

  async listPaymentPlans(artisanId: string) {
    return this.plans.find({ where: { artisanId }, order: { createdAt: 'DESC' } });
  }

  async deletePaymentPlan(artisanId: string, id: string) {
    const plan = await this.plans.findOne({ where: { id, artisanId } });
    if (!plan) throw new NotFoundException('Payment plan not found');
    await this.plans.delete(id);
    return { message: 'Payment plan deleted' };
  }

  // ---------- Requests ----------
  async createRequest(apprenticeId: string, dto: CreateApprenticeshipRequestDto) {
    const artisan = await this.users.findOne({ where: { id: dto.artisanId } });
    if (!artisan || (artisan.accountType !== AccountType.WORKER && artisan.accountType !== AccountType.BOTH)) {
      throw new NotFoundException('Artisan not found');
    }
    const profile = await this.workerProfiles.findOne({ where: { userId: dto.artisanId } });
    if (!profile?.acceptsApprentices) {
      throw new BadRequestException('This artisan is not accepting apprentices right now');
    }
    const offered = profile.apprenticePeriods ?? [];
    if (offered.length && !offered.includes(dto.requestedPeriodMonths)) {
      throw new BadRequestException('Requested period is not offered by this artisan');
    }
    const existing = await this.requests.findOne({
      where: { apprenticeId, artisanId: dto.artisanId, status: ApprenticeshipRequestStatus.PENDING },
    });
    if (existing) throw new BadRequestException('You already have a pending request to this artisan');

    const req = await this.requests.save(
      this.requests.create({
        apprenticeId,
        artisanId: dto.artisanId,
        requestedPeriodMonths: dto.requestedPeriodMonths,
        message: dto.message,
        status: ApprenticeshipRequestStatus.PENDING,
      }),
    );

    await this.notifications.create(dto.artisanId, {
      type: NotificationType.APPLICATION,
      title: 'New apprenticeship request',
      body: `Someone requested to be your apprentice for ${dto.requestedPeriodMonths} month(s).`,
      data: { requestId: req.id },
    });

    return req;
  }

  async listMyRequests(apprenticeId: string) {
    return this.requests.find({
      where: { apprenticeId },
      relations: relationsOf(['artisan', 'artisan.workerProfile']),
      order: { createdAt: 'DESC' },
    });
  }

  async listReceivedRequests(artisanId: string, status?: string) {
    const where: any = { artisanId };
    if (status) where.status = status;
    return this.requests.find({
      where,
      relations: relationsOf(['apprentice', 'apprentice.apprenticeProfile']),
      order: { createdAt: 'DESC' },
    });
  }

  async getRequest(id: string, userId: string) {
    const req = await this.requests.findOne({
      where: { id },
      relations: relationsOf(['apprentice', 'artisan']),
    });
    if (!req) throw new NotFoundException('Request not found');
    if (req.apprenticeId !== userId && req.artisanId !== userId) {
      throw new ForbiddenException('Not your request');
    }
    return req;
  }

  async updateRequestStatus(artisanId: string, id: string, dto: UpdateApprenticeshipRequestStatusDto) {
    const req = await this.requests.findOne({ where: { id } });
    if (!req) throw new NotFoundException('Request not found');
    if (req.artisanId !== artisanId) throw new ForbiddenException('Not your request');
    if (req.status !== ApprenticeshipRequestStatus.PENDING) {
      throw new BadRequestException('Request already decided');
    }
    const status = dto.status === 'ACCEPTED' ? ApprenticeshipRequestStatus.ACCEPTED : ApprenticeshipRequestStatus.REJECTED;
    req.status = status;
    await this.requests.save(req);

    if (status === ApprenticeshipRequestStatus.ACCEPTED) {
      const start = new Date();
      const end = new Date(start);
      end.setMonth(end.getMonth() + req.requestedPeriodMonths);

      let paymentPlan: ApprenticePaymentPlan | null = null;
      if (dto.paymentPlanId) {
        paymentPlan = await this.plans.findOne({ where: { id: dto.paymentPlanId, artisanId: req.artisanId } });
      }

      const contract = await this.contracts.save(
        this.contracts.create({
          requestId: req.id,
          artisanId: req.artisanId,
          apprenticeId: req.apprenticeId,
          periodMonths: req.requestedPeriodMonths,
          startDate: start,
          endDate: end,
          status: ApprenticeshipStatus.ACTIVE,
          paymentPlanId: paymentPlan?.id,
        }),
      );

      // Generate invoices from the payment plan, one per installment.
      if (paymentPlan) {
        const perInstallment = Math.round((paymentPlan.totalAmount / Math.max(1, paymentPlan.installments)) * 100) / 100;
        for (let i = 0; i < paymentPlan.installments; i++) {
          const due = new Date(start);
          due.setMonth(due.getMonth() + i);
          await this.invoices.save(
            this.invoices.create({
              userId: req.apprenticeId,
              title: `Apprenticeship fee (${i + 1}/${paymentPlan.installments})`,
              apprenticeshipId: contract.id,
              data: {
                amount: perInstallment,
                currency: paymentPlan.currency,
                dueDate: due.toISOString(),
                status: 'PENDING',
                installment: i + 1,
                totalInstallments: paymentPlan.installments,
                total: paymentPlan.totalAmount,
              },
            }),
          );
        }
      }

      await this.notifications.create(req.apprenticeId, {
        type: NotificationType.APPLICATION,
        title: 'Apprenticeship accepted',
        body: `Your apprenticeship request was accepted for ${req.requestedPeriodMonths} month(s).`,
        data: { requestId: req.id, apprenticeshipId: contract.id },
      });
      return { request: req, apprenticeship: contract };
    }

    await this.notifications.create(req.apprenticeId, {
      type: NotificationType.APPLICATION,
      title: 'Apprenticeship request declined',
      body: 'Your apprenticeship request was declined.',
      data: { requestId: req.id },
    });
    return { request: req };
  }

  async withdrawRequest(apprenticeId: string, id: string) {
    const req = await this.requests.findOne({ where: { id } });
    if (!req) throw new NotFoundException('Request not found');
    if (req.apprenticeId !== apprenticeId) throw new ForbiddenException('Not your request');
    if (req.status !== ApprenticeshipRequestStatus.PENDING) {
      throw new BadRequestException('Only pending requests can be withdrawn');
    }
    req.status = ApprenticeshipRequestStatus.WITHDRAWN;
    await this.requests.save(req);
    return { message: 'Request withdrawn' };
  }

  // ---------- Contracts ----------
  async listMyApprenticeships(userId: string) {
    return this.contracts.find({
      where: [{ artisanId: userId }, { apprenticeId: userId }],
      relations: relationsOf(['artisan', 'apprentice', 'paymentPlan']),
      order: { createdAt: 'DESC' },
    });
  }

  async getApprenticeship(id: string, userId: string) {
    const c = await this.contracts.findOne({
      where: { id },
      relations: relationsOf(['artisan', 'apprentice', 'paymentPlan', 'request']),
    });
    if (!c) throw new NotFoundException('Apprenticeship not found');
    if (c.artisanId !== userId && c.apprenticeId !== userId) {
      throw new ForbiddenException('Not your apprenticeship');
    }
    return c;
  }

  async updateApprenticeshipStatus(userId: string, id: string, status: ApprenticeshipStatus) {
    const c = await this.contracts.findOne({ where: { id } });
    if (!c) throw new NotFoundException('Apprenticeship not found');
    if (c.artisanId !== userId) throw new ForbiddenException('Only the artisan can update status');
    c.status = status;
    await this.contracts.save(c);
    const title = status === ApprenticeshipStatus.COMPLETED ? 'Apprenticeship completed' : 'Apprenticeship updated';
    const body = status === ApprenticeshipStatus.COMPLETED
      ? 'Congratulations — your apprenticeship is complete. Your certificate is ready.'
      : `Your apprenticeship was marked ${status.toLowerCase()}.`;
    await this.notifications.create(c.apprenticeId, {
      type: NotificationType.SYSTEM,
      title,
      body,
      data: { apprenticeshipId: c.id },
    });
    await this.notifications.create(c.artisanId, {
      type: NotificationType.SYSTEM,
      title,
      body: `Apprenticeship marked ${status.toLowerCase()}.`,
      data: { apprenticeshipId: c.id },
    });
    return c;
  }

  // ---------- Progress ----------
  async listProgress(apprenticeshipId: string, userId: string) {
    const c = await this.contracts.findOne({ where: { id: apprenticeshipId } });
    if (!c) throw new NotFoundException('Apprenticeship not found');
    if (c.artisanId !== userId && c.apprenticeId !== userId) throw new ForbiddenException('Not your apprenticeship');
    return this.progressRepo.find({
      where: { apprenticeshipId },
      relations: relationsOf(['author']),
      order: { createdAt: 'DESC' },
    });
  }

  async addProgress(apprenticeshipId: string, userId: string, note: string, milestone?: string) {
    const c = await this.contracts.findOne({ where: { id: apprenticeshipId } });
    if (!c) throw new NotFoundException('Apprenticeship not found');
    if (c.artisanId !== userId && c.apprenticeId !== userId) throw new ForbiddenException('Not your apprenticeship');
    const entry = await this.progressRepo.save(
      this.progressRepo.create({ apprenticeshipId, authorId: userId, note, milestone }),
    );
    const other = userId === c.artisanId ? c.apprenticeId : c.artisanId;
    await this.notifications.create(other, {
      type: NotificationType.SYSTEM,
      title: 'New progress note',
      body: note.slice(0, 120),
      data: { apprenticeshipId: c.id },
    });
    return entry;
  }

  // ---------- Admin stats ----------
  async adminStats() {
    const [requests, contracts, active, completed, cancelled] = await Promise.all([
      this.requests.count(),
      this.contracts.count(),
      this.contracts.count({ where: { status: ApprenticeshipStatus.ACTIVE } }),
      this.contracts.count({ where: { status: ApprenticeshipStatus.COMPLETED } }),
      this.contracts.count({ where: { status: ApprenticeshipStatus.CANCELLED } }),
    ]);
    const pendingRequests = await this.requests.count({ where: { status: ApprenticeshipRequestStatus.PENDING } });
    return { requests, pendingRequests, contracts, active, completed, cancelled };
  }

  // ---------- Admin ----------
  async listAllApprenticeships(status?: string) {
    const where: any = {};
    if (status) where.status = status;
    return this.contracts.find({
      where,
      relations: relationsOf(['artisan', 'apprentice', 'paymentPlan']),
      order: { createdAt: 'DESC' },
    });
  }

  async listAllRequests(status?: string) {
    const where: any = {};
    if (status) where.status = status;
    return this.requests.find({
      where,
      relations: relationsOf(['apprentice', 'artisan']),
      order: { createdAt: 'DESC' },
    });
  }

  private async ensureWorkerProfile(userId: string) {
    let profile = await this.workerProfiles.findOne({ where: { userId } });
    if (!profile) {
      profile = this.workerProfiles.create({ userId });
      await this.workerProfiles.save(profile);
    }
    return profile;
  }
}
