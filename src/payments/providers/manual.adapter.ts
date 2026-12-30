import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Wallet } from '../../entities';
import { SettingsService } from '../../settings/settings.service';
import { PaystackService } from '../paystack.service';
import {
  FundingCheckout,
  FundingParams,
  FundingStatus,
  PaymentProviderAdapter,
  PayoutAccountParams,
  PayoutAccountResult,
  ProviderBank,
  ResolvedAccount,
  WithdrawalParams,
  WithdrawalResult,
} from './payment-provider.interface';

/** Existing Paystack integration, kept as an adapter so it can be switched back on at any time. */
@Injectable()
export class PaystackAdapter implements PaymentProviderAdapter {
  readonly id = 'paystack' as const;

  constructor(
    private readonly paystack: PaystackService,
    private readonly config: ConfigService,
    private readonly settings: SettingsService,
  ) {}

  private async enabled() {
    const providers = await this.settings.get('payments.providers');
    return providers?.paystack?.enabled !== false;
  }

  async isConfigured() {
    return (await this.enabled()) && !!this.config.get<string>('PAYSTACK_SECRET_KEY');
  }

  async createFunding(params: FundingParams): Promise<FundingCheckout> {
    if (!(await this.isConfigured())) {
      throw new BadRequestException('Card payments are not available right now. Top up your wallet by bank transfer instead.');
    }
    const email = params.customer?.email;
    if (!email) throw new BadRequestException('Add an email address to your account to pay by card');
    const init = await this.paystack.initialize({
      email,
      amountKobo: Math.round(params.amount * 100),
      reference: params.reference,
      callbackUrl: params.redirectUrl,
      metadata: { ...(params.metadata || {}) },
    });
    return {
      providerReference: init.reference || params.reference,
      checkoutUrl: init.authorization_url,
      providerDisplayReference: init.reference,
    };
  }

  async verifyFunding(providerReference: string): Promise<FundingStatus> {
    const data = await this.paystack.verify(providerReference);
    const raw = String(data.status || '').toLowerCase();
    return {
      status: raw === 'success' ? 'SUCCESS' : ['failed', 'abandoned', 'reversed'].includes(raw) ? 'FAILED' : 'PENDING',
      amount: data.amount != null ? Number(data.amount) / 100 : undefined,
      providerReference: data.reference || providerReference,
      raw: data,
    };
  }

  async listBanks(): Promise<ProviderBank[]> {
    if (!(await this.isConfigured())) return [];
    return this.paystack.listBanks();
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount> {
    const resolved = await this.paystack.resolveAccount(accountNumber, bankCode);
    return { accountNumber, accountName: resolved.account_name, bankCode };
  }

  async ensurePayoutAccount(wallet: Wallet, params: PayoutAccountParams): Promise<PayoutAccountResult> {
    if (wallet.payoutProvider === this.id && wallet.recipientCode) {
      return { payoutAccountId: wallet.recipientCode, accountName: params.accountName };
    }
    const recipient = await this.paystack.createTransferRecipient({
      name: params.accountName,
      accountNumber: params.accountNumber,
      bankCode: params.bankCode,
    });
    return { payoutAccountId: recipient.recipient_code, accountName: params.accountName };
  }

  async initiateWithdrawal(params: WithdrawalParams): Promise<WithdrawalResult> {
    if (!(await this.isConfigured())) {
      throw new BadRequestException('Bank payouts are not available right now. Contact support to arrange a payout.');
    }
    const recipientCode = params.recipientCode || params.payoutAccountId;
    if (!recipientCode) throw new BadRequestException('Add a bank account before withdrawing');
    const transfer = await this.paystack.initiateTransfer({
      amountKobo: Math.round(params.amount * 100),
      recipientCode,
      reference: params.reference,
      reason: 'Trovia withdrawal',
    });
    return {
      providerRef: transfer.transfer_code || transfer.reference || params.reference,
      status: transfer.status === 'success' ? 'SUCCESS' : transfer.status === 'failed' ? 'FAILED' : 'PENDING',
      raw: transfer,
    };
  }
}

/** Fallback when no online processor is configured: bank-transfer top-ups and admin-approved payouts. */
@Injectable()
export class ManualAdapter implements PaymentProviderAdapter {
  readonly id = 'manual' as const;

  async isConfigured() {
    return true;
  }

  async createFunding(_params: FundingParams): Promise<FundingCheckout> {
    throw new BadRequestException('Online payments are not available right now. Use the bank transfer option to add money.');
  }

  async verifyFunding(_providerReference: string): Promise<FundingStatus> {
    return { status: 'PENDING' };
  }

  async listBanks(): Promise<ProviderBank[]> {
    return [];
  }

  async resolveAccount(_accountNumber: string, _bankCode: string): Promise<ResolvedAccount> {
    throw new BadRequestException('Bank accounts can only be saved when payouts are enabled.');
  }

  async ensurePayoutAccount(_wallet: Wallet, _params: PayoutAccountParams): Promise<PayoutAccountResult> {
    throw new BadRequestException('Bank accounts can only be saved when payouts are enabled.');
  }

  async initiateWithdrawal(_params: WithdrawalParams): Promise<WithdrawalResult> {
    throw new BadRequestException('Bank payouts are not available right now. Contact support to arrange a payout.');
  }
}
