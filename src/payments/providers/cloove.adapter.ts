import { BadRequestException, Injectable } from '@nestjs/common';
import { Wallet } from '../../entities';
import { ClooveClient } from './cloove.client';
import {
  FundingBankTransfer,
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

/** Appends our transaction reference so the callback page can confirm the payment. */
function withReference(url: string | undefined, reference: string) {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    parsed.searchParams.set('reference', reference);
    return parsed.toString();
  } catch {
    return url;
  }
}

function normalizeStatus(status?: string): FundingStatus['status'] {
  const value = String(status || '').toLowerCase();
  if (['paid', 'success', 'successful', 'completed', 'cleared'].includes(value)) return 'SUCCESS';
  if (['failed', 'expired', 'cancelled', 'canceled', 'reversed'].includes(value)) return 'FAILED';
  return 'PENDING';
}

@Injectable()
export class ClooveAdapter implements PaymentProviderAdapter {
  readonly id = 'cloove' as const;

  constructor(private readonly cloove: ClooveClient) {}

  async isConfigured() {
    const config = await this.cloove.config();
    return !!(config.enabled && config.apiKey);
  }

  async createFunding(params: FundingParams): Promise<FundingCheckout> {
    const config = await this.cloove.config();
    const customer = params.customer
      ? {
          name: params.customer.name || undefined,
          email: params.customer.email || undefined,
          phone_number: params.customer.phone || undefined,
        }
      : undefined;
    const response = await this.cloove.createWalletTopUpLink(
      {
        title: params.title,
        amount: Math.round(params.amount),
        description: params.description,
        redirectUrl: withReference(params.redirectUrl, params.reference),
        customer: customer && (customer.email || customer.phone_number) ? customer : undefined,
      },
      params.reference,
    );
    const data = response?.data ?? response ?? {};
    const providerReference = data.id || data.paymentLinkId || data.reference;
    if (!providerReference) throw new BadRequestException('Cloove did not return a payment link reference');
    const displayReference = data.reference || providerReference;
    const checkoutUrl =
      data.url ||
      data.checkoutUrl ||
      data.checkout_url ||
      data.paymentUrl ||
      data.payment_url ||
      data.link ||
      data.shortUrl ||
      `${config.checkoutBaseUrl}/${encodeURIComponent(displayReference)}`;
    return { providerReference: String(providerReference), checkoutUrl, providerDisplayReference: displayReference };
  }

  async createBankTransfer(params: {
    reference: string;
    providerReference: string;
    displayReference?: string;
    amount?: number;
    customer?: { name?: string; email?: string; phone?: string };
  }): Promise<FundingBankTransfer> {
    const customerName = params.customer?.name || 'Trovia customer';
    const response = await this.cloove.startBankTransfer(params.displayReference || params.providerReference, {
      customerName,
      email: params.customer?.email || undefined,
      phoneNumber: params.customer?.phone || undefined,
      amount: params.amount ? Math.round(params.amount) : undefined,
    });
    const payload = response?.data ?? response ?? {};
    // The checkout API returns { sessionId, payment: {...} }; keep fallbacks for flat shapes.
    const account = payload.payment || payload.account || payload.bankTransfer || payload.bank_transfer || payload;
    const accountNumber =
      account.accountNumber || account.account_number || payload.accountNumber || payload.account_number;
    if (!accountNumber) throw new BadRequestException('Cloove did not return a bank transfer account number');
    const bankName = account.bankName || account.bank_name || account.bank?.name || 'Bank';
    const accountName = account.accountName || account.account_name || payload.accountName || payload.account_name;
    const bankCode = account.bankCode || account.bank_code || payload.bankCode || payload.bank_code;
    const expiresAt = account.expiresAt || account.expires_at || payload.expiresAt || payload.expires_at;
    return {
      bankName: String(bankName),
      accountNumber: String(accountNumber),
      accountName: accountName ? String(accountName) : undefined,
      bankCode: bankCode ? String(bankCode) : undefined,
      expiresAt: expiresAt ? String(expiresAt) : undefined,
    };
  }

  async verifyFunding(providerReference: string): Promise<FundingStatus> {
    let link: any;
    try {
      link = await this.cloove.paymentLink(providerReference);
    } catch {
      // The stored reference may be a display reference (CLV-PL-...), which the detail endpoint does not accept.
      const list = await this.cloove.listPaymentLinks({ search: providerReference, limit: 5 });
      const rows = list?.data ?? [];
      link = rows.find((l: any) => l.id === providerReference || l.reference === providerReference) || rows[0];
    }
    if (!link) return { status: 'PENDING', providerReference };
    return {
      status: normalizeStatus(link.status),
      amount: Number(link.amount ?? link.paidAmount ?? 0) || undefined,
      providerReference: link.id || providerReference,
      raw: link,
    };
  }

  async listBanks(): Promise<ProviderBank[]> {
    return (await this.cloove.listBanks()).map((b) => ({ name: b.name, code: b.code }));
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount> {
    const res = await this.cloove.resolveAccount(accountNumber, bankCode);
    const data = res?.data ?? res ?? {};
    const accountName = data.accountName || data.account_name;
    if (!accountName) throw new BadRequestException('Could not confirm the account name for this bank account');
    return {
      accountNumber: data.accountNumber || data.account_number || accountNumber,
      accountName,
      bankCode,
    };
  }

  async ensurePayoutAccount(wallet: Wallet, params: PayoutAccountParams): Promise<PayoutAccountResult> {
    if (wallet.payoutProvider === this.id && wallet.payoutAccountId) {
      return { payoutAccountId: wallet.payoutAccountId, accountName: params.accountName };
    }
    const res = await this.cloove.addPayoutAccount(
      {
        bankName: params.bankName,
        accountNumber: params.accountNumber,
        accountName: params.accountName,
        bankCode: params.bankCode,
      },
      `${wallet.userId}-${params.accountNumber}`,
    );
    const data = res?.data ?? res ?? {};
    if (!data.id) throw new BadRequestException('Cloove did not return a payout account');
    return { payoutAccountId: data.id, accountName: data.accountName || data.account_name || params.accountName };
  }

  async initiateWithdrawal(params: WithdrawalParams): Promise<WithdrawalResult> {
    if (!params.payoutAccountId) {
      throw new BadRequestException('Add a bank account before withdrawing');
    }
    const res = await this.cloove.initiateWithdrawal(
      { amount: Math.round(params.amount), payoutAccountId: params.payoutAccountId },
      params.reference,
    );
    const data = res?.data ?? res ?? {};
    const withdrawal = data.withdrawal ?? data;
    const providerRef = withdrawal.id || withdrawal.externalReference || params.reference;
    const rawStatus = String(withdrawal.status || 'PENDING');
    return {
      providerRef,
      status: rawStatus === 'SUCCESS' || rawStatus === 'COMPLETED' ? 'SUCCESS' : rawStatus === 'FAILED' ? 'FAILED' : 'PENDING',
      raw: withdrawal,
    };
  }
}
