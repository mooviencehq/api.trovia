import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog, Transaction, TransactionStatus, TransactionType } from '../entities';
import { SettingsService, maskProviderSecrets } from '../settings/settings.service';
import { ClooveClient, normalizeCheckoutBaseUrl } from './providers/cloove.client';
import { PaymentProvidersService } from './providers/payment-providers.service';
import { PaymentsService } from './payments.service';

export interface UpdateProviderConfigInput {
  activeProvider?: 'cloove' | 'paystack' | 'manual';
  cloove?: {
    apiKey?: string;
    webhookSecret?: string;
    baseUrl?: string;
    checkoutBaseUrl?: string;
    enabled?: boolean;
    testMode?: boolean;
  };
  paystack?: { enabled?: boolean };
  manual?: { enabled?: boolean };
}

const PROVIDERS = ['cloove', 'paystack', 'manual'];

function isMasked(value?: string) {
  return !!value && value.startsWith('••••');
}

/** Admin-side management of payment providers and Cloove's own transaction records. */
@Injectable()
export class PaymentsAdminService {
  constructor(
    @InjectRepository(AuditLog) private readonly auditLogs: Repository<AuditLog>,
    @InjectRepository(Transaction) private readonly transactions: Repository<Transaction>,
    private readonly settings: SettingsService,
    private readonly config: ConfigService,
    private readonly cloove: ClooveClient,
    private readonly providers: PaymentProvidersService,
    private readonly payments: PaymentsService,
  ) {}

  private audit(actorId: string | undefined, action: string, entity: string, entityId?: string, metadata?: unknown) {
    return this.auditLogs.save(this.auditLogs.create({ actorId, action, entity, entityId, metadata }));
  }

  private webhookUrl() {
    const prefix = this.config.get<string>('API_PREFIX', 'api');
    const base = (
      this.config.get<string>('API_PUBLIC_URL') ||
      this.config.get<string>('BACKEND_URL') ||
      `http://localhost:${this.config.get<number>('PORT', 4000)}`
    ).replace(/\/$/, '');
    return `${base}/${prefix}/payments/webhook/cloove`;
  }

  async getConfig() {
    const providers = await this.settings.get('payments.providers');
    const activeProvider = await this.providers.configuredId();
    const cloove = providers.cloove || {};
    const masked = maskProviderSecrets(providers);
    return {
      activeProvider,
      webhookUrl: this.webhookUrl(),
      providers: {
        cloove: {
          apiKey: masked.cloove?.apiKey || '',
          apiKeySet: !!cloove.apiKey,
          webhookSecret: masked.cloove?.webhookSecret || '',
          webhookSecretSet: !!cloove.webhookSecret,
          baseUrl: cloove.baseUrl || 'https://api.clooveai.com',
          checkoutBaseUrl: normalizeCheckoutBaseUrl(cloove.checkoutBaseUrl),
          enabled: cloove.enabled !== false,
          testMode: !!cloove.testMode,
          configured: !!(cloove.apiKey && cloove.enabled !== false),
        },
        paystack: {
          enabled: providers.paystack?.enabled !== false,
          configured: providers.paystack?.enabled !== false && !!this.config.get<string>('PAYSTACK_SECRET_KEY'),
        },
        manual: { enabled: providers.manual?.enabled !== false, configured: true },
      },
    };
  }

  async updateConfig(actorId: string, input: UpdateProviderConfigInput) {
    const current = await this.settings.get('payments.providers');
    const next: any = {
      ...current,
      cloove: { ...current.cloove },
      paystack: { ...current.paystack },
      manual: { ...current.manual },
    };
    if (input.activeProvider) {
      if (!PROVIDERS.includes(input.activeProvider)) throw new BadRequestException('Unknown payment provider');
      await this.settings.set('payments.activeProvider', input.activeProvider);
    }
    if (input.cloove) {
      const c = input.cloove;
      if (c.apiKey !== undefined && c.apiKey.trim() && !isMasked(c.apiKey)) next.cloove.apiKey = c.apiKey.trim();
      if (c.webhookSecret !== undefined && c.webhookSecret.trim() && !isMasked(c.webhookSecret)) {
        next.cloove.webhookSecret = c.webhookSecret.trim();
      }
      if (c.baseUrl !== undefined) next.cloove.baseUrl = c.baseUrl.trim() || 'https://api.clooveai.com';
      if (c.checkoutBaseUrl !== undefined) {
        next.cloove.checkoutBaseUrl = c.checkoutBaseUrl.trim() || 'https://app.clooveai.com/pay';
      }
      if (c.enabled !== undefined) next.cloove.enabled = !!c.enabled;
      if (c.testMode !== undefined) next.cloove.testMode = !!c.testMode;
    }
    if (input.paystack?.enabled !== undefined) next.paystack.enabled = !!input.paystack.enabled;
    if (input.manual?.enabled !== undefined) next.manual.enabled = !!input.manual.enabled;
    await this.settings.set('payments.providers', next);
    await this.audit(actorId, 'PAYMENT_PROVIDER_UPDATED', 'Setting', 'payments.providers', {
      activeProvider: input.activeProvider,
      cloove: input.cloove ? { ...input.cloove, apiKey: input.cloove.apiKey ? 'updated' : undefined, webhookSecret: input.cloove.webhookSecret ? 'updated' : undefined } : undefined,
    });
    return this.getConfig();
  }

  /** Checks the Cloove key works and returns the Cloove wallet balance. */
  async testCloove() {
    const [health, balance] = await Promise.all([
      this.cloove.health().catch((e) => ({ error: e?.message || 'Health check failed' })),
      this.cloove.walletBalance().catch((e) => ({ error: e?.message || 'Could not load balance' })),
    ]);
    return { health, balance };
  }

  /** Cloove-side wallet, transactions, payout accounts and withdrawals for the admin panel. */
  async clooveOverview() {
    const safe = async <T>(fn: () => Promise<T>, fallback: any = null) => {
      try {
        return await fn();
      } catch (error: any) {
        return { error: error?.message || 'Cloove request failed', ...(fallback || {}) };
      }
    };
    const [balance, depositAccounts, payoutAccounts, transactions, withdrawals] = await Promise.all([
      safe(() => this.cloove.walletBalance()),
      safe(() => this.cloove.depositAccounts()),
      safe(() => this.cloove.payoutAccounts(), { data: [] }),
      safe(() => this.cloove.financeTransactions({ page: 1, limit: 20 })),
      safe(() => this.cloove.withdrawals({ page: 1, limit: 20 })),
    ]);
    return {
      configured: await (async () => (await this.getConfig()).providers.cloove.configured)(),
      balance,
      depositAccounts,
      payoutAccounts,
      transactions,
      withdrawals,
      fetchedAt: new Date().toISOString(),
    };
  }

  /**
   * Rechecks pending local transactions against Cloove: settles paid funding links and updates
   * pending withdrawals. Returns how many records changed.
   */
  async syncCloove() {
    const pending = await this.transactions.find({
      where: { provider: 'cloove', status: TransactionStatus.PENDING },
      order: { createdAt: 'DESC' },
      take: 200,
    });
    let depositsSettled = 0;
    let withdrawalsUpdated = 0;
    const errors: string[] = [];

    const deposits = pending.filter((t) => t.type !== TransactionType.WITHDRAWAL);
    for (const tx of deposits) {
      try {
        const res: any = await this.payments.settle(tx.reference);
        if (res?.status === TransactionStatus.SUCCESS) depositsSettled += 1;
      } catch (error: any) {
        errors.push(`${tx.reference}: ${error?.message || 'failed'}`);
      }
    }

    const pendingWithdrawals = pending.filter((t) => t.type === TransactionType.WITHDRAWAL);
    if (pendingWithdrawals.length) {
      try {
        const res: any = await this.cloove.withdrawals({ page: 1, limit: 50 });
        const data = res?.data ?? res;
        const rows: any[] = Array.isArray(data)
          ? data
          : Array.isArray(data?.items)
            ? data.items
            : Array.isArray(data?.withdrawals)
              ? data.withdrawals
              : [];
        for (const tx of pendingWithdrawals) {
          const remote = rows.find(
            (w) =>
              w.id === tx.providerRef ||
              w.externalReference === tx.providerRef ||
              w.externalReference === tx.reference ||
              w.reference === tx.reference,
          );
          if (!remote) continue;
          const status = String(remote.status || '').toUpperCase();
          if (status === 'SUCCESS' || status === 'COMPLETED') {
            await this.payments.finalizeWithdrawal(tx.id, true, { clooveStatus: status });
            withdrawalsUpdated += 1;
          } else if (status === 'FAILED' || status === 'REVERSED') {
            await this.payments.finalizeWithdrawal(tx.id, false, { clooveStatus: status });
            withdrawalsUpdated += 1;
          }
        }
      } catch (error: any) {
        errors.push(`withdrawals: ${error?.message || 'failed'}`);
      }
    }

    return { checked: pending.length, depositsSettled, withdrawalsUpdated, errors };
  }
}
