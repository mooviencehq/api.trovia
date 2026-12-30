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
    const payment = payload.payment || payload.account || payload.bankTransfer || payload.bank_transfer || payload;
    const account = payment.transfer || payment;
    const pick = (...values: any[]) => values.find((v) => v !== undefined && v !== null && v !== '');
    let accountNumber = pick(account.accountNumber, account.account_number, payment.accountNumber, payload.accountNumber);
    if (!accountNumber) throw new BadRequestException('Cloove did not return a bank transfer account number');
    let bankName = pick(account.bankName, account.bank_name, typeof account.bank === 'string' ? account.bank : account.bank?.name, payment.bankName, payment.bank_name);
    let accountName = pick(account.accountName, account.account_name, payment.accountName, payment.account_name);
    let bankCode = pick(account.bankCode, account.bank_code, payment.bankCode, payment.bank_code);
    let expiresAt = pick(account.expiresAt, account.expires_at, payment.expiresAt, payment.expires_at);
    let amount = pick(account.amount, payment.amount);
    let fee = pick(account.fee, payment.fee);
    // The start response can omit the bank name. Check-payment has the full transfer details.
    if (!bankName || !accountName || !amount) {
      try {
        const check = await this.cloove.checkoutPayment(params.displayReference || params.providerReference, payload.sessionId);
        const checkData = check?.data ?? check ?? {};
        const transfer = checkData.transfer || checkData.payment?.transfer;
        if (transfer) {
          bankName = pick(transfer.bankName, transfer.bank_name, bankName);
          accountName = pick(transfer.accountName, transfer.account_name, accountName);
          accountNumber = pick(transfer.accountNumber, transfer.account_number, accountNumber);
          bankCode = pick(transfer.bankCode, transfer.bank_code, bankCode);
          expiresAt = pick(transfer.expiresAt, transfer.expires_at, expiresAt);
          amount = pick(transfer.amount, amount);
          fee = pick(transfer.fee, fee);
        }
      } catch {
        // Keep the values from the start response.
      }
    }
    return {
      bankName: bankName ? String(bankName) : 'Bank',
      accountNumber: String(accountNumber),
      accountName: accountName ? String(accountName) : undefined,
      bankCode: bankCode ? String(bankCode) : undefined,
      expiresAt: expiresAt ? String(expiresAt) : undefined,
      amount: amount != null ? Number(amount) : undefined,
      fee: fee != null ? Number(fee) : undefined,
    };
  }

  async verifyFunding(
    providerReference: string,
    context?: { displayReference?: string; reference?: string },
  ): Promise<FundingStatus> {
    const displayReference =
      context?.displayReference || (providerReference.startsWith('CLV-PL-') ? providerReference : undefined);
    if (displayReference) {
      try {
        const check = await this.cloove.checkoutPayment(displayReference);
        const data = check?.data ?? check ?? {};
        const state = String(data.state || '').toLowerCase();
        const status = String(data.status || '').toUpperCase();
        const paid = data.paid;
        const isPaid =
          (paid !== null && paid !== undefined && paid !== false) ||
          data.verified === true ||
          ['paid', 'confirmed', 'success', 'successful', 'completed'].includes(state) ||
          ['PAID', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED'].includes(status);
        const isFailed =
          ['expired', 'cancelled', 'canceled', 'failed'].includes(state) ||
          ['EXPIRED', 'CANCELLED', 'CANCELED', 'FAILED'].includes(status);
        const amount =
          Number(
            (typeof paid === 'object' && paid
              ? paid.subtotal ?? paid.amount
              : undefined) ??
              data.transfer?.subtotal ??
              data.totalAmount ??
              data.transfer?.amount ??
              0,
          ) || undefined;
        return {
          status: isPaid ? 'SUCCESS' : isFailed ? 'FAILED' : 'PENDING',
          amount: isPaid ? amount : undefined,
          providerReference,
          raw: data,
        };
      } catch {
        // Fall back to the authenticated payment link status below.
      }
    }
    let link: any;
    try {
      link = await this.cloove.paymentLink(providerReference);
    } catch {
      // The stored reference may be a display reference (CLV-PL-...), which the detail endpoint does not accept.
      const list = await this.cloove.listPaymentLinks({ search: displayReference || providerReference, limit: 5 });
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
