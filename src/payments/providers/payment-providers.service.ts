import { BadGatewayException, Injectable } from '@nestjs/common';
import { SettingsService } from '../../settings/settings.service';
import { ClooveAdapter } from './cloove.adapter';
import { ManualAdapter, PaystackAdapter } from './manual.adapter';
import { PaymentProviderAdapter, ProviderBank, ProviderId } from './payment-provider.interface';

const PROVIDER_IDS: ProviderId[] = ['cloove', 'paystack', 'manual'];

/**
 * Resolves the active payment adapter from admin settings. Wallet balances and transaction
 * history stay in our database, so switching adapters does not affect users' money.
 */
@Injectable()
export class PaymentProvidersService {
  constructor(
    private readonly settings: SettingsService,
    private readonly cloove: ClooveAdapter,
    private readonly paystack: PaystackAdapter,
    private readonly manual: ManualAdapter,
  ) {}

  private adapterFor(id: string): PaymentProviderAdapter {
    if (id === 'cloove') return this.cloove;
    if (id === 'paystack') return this.paystack;
    return this.manual;
  }

  async configuredId(): Promise<ProviderId> {
    const id = ((await this.settings.get('payments.activeProvider')) || 'cloove') as ProviderId;
    return PROVIDER_IDS.includes(id) ? id : 'cloove';
  }

  /** The active adapter, or Manual when the selected provider has no credentials yet. */
  async active(): Promise<PaymentProviderAdapter> {
    const adapter = this.adapterFor(await this.configuredId());
    return (await adapter.isConfigured()) ? adapter : this.manual;
  }

  /** Adapter that owns an existing transaction/provider reference (used for verification and webhooks). */
  async forProvider(id?: string): Promise<PaymentProviderAdapter> {
    return this.adapterFor(String(id || '').toLowerCase());
  }

  async isOnlineEnabled() {
    return (await this.active()).id !== 'manual';
  }

  private bankCache: { at: number; banks: ProviderBank[] } | null = null;

  /**
   * Bank list for withdrawals. Uses the active provider, keeps the last good list for a day,
   * and falls back to Paystack bank codes when the active provider is down.
   */
  /** Resolve an account name with the active provider, falling back to Paystack when configured. */
  async resolveAccount(accountNumber: string, bankCode: string) {
    const adapter = await this.active();
    try {
      return await adapter.resolveAccount(accountNumber, bankCode);
    } catch (error) {
      if (adapter.id !== 'paystack' && (await this.paystack.isConfigured())) {
        try {
          return await this.paystack.resolveAccount(accountNumber, bankCode);
        } catch {
          // Return the active provider's error below.
        }
      }
      throw error;
    }
  }

  async listBanks(): Promise<ProviderBank[]> {
    const adapter = await this.active();
    try {
      const banks = await adapter.listBanks();
      if (banks?.length) {
        this.bankCache = { at: Date.now(), banks };
        return banks;
      }
    } catch {
      // The active provider may be down; try the cache and the fallback below.
    }
    if (this.bankCache && Date.now() - this.bankCache.at < 86_400_000) return this.bankCache.banks;
    if (adapter.id !== 'paystack' && (await this.paystack.isConfigured())) {
      try {
        const banks = await this.paystack.listBanks();
        if (banks.length) return banks;
      } catch {
        // Fall through to the error below.
      }
    }
    if (this.bankCache) return this.bankCache.banks;
    throw new BadGatewayException('Could not load the bank list right now. Please try again.');
  }
}
