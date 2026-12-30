import { Injectable } from '@nestjs/common';
import { SettingsService } from '../../settings/settings.service';
import { ClooveAdapter } from './cloove.adapter';
import { ManualAdapter, PaystackAdapter } from './manual.adapter';
import { PaymentProviderAdapter, ProviderId } from './payment-provider.interface';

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
}
