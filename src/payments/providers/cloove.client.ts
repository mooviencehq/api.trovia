import { BadGatewayException, Injectable } from '@nestjs/common';
import axios, { AxiosInstance, Method } from 'axios';
import { createHmac, timingSafeEqual } from 'crypto';
import { SettingsService } from '../../settings/settings.service';

/** Hosted checkout lives at /pay/:reference; older settings saved the invalid /checkout path. */
export function normalizeCheckoutBaseUrl(value?: string) {
  const url = (value || '').trim().replace(/\/$/, '');
  if (!url || url === 'https://app.clooveai.com/checkout') return 'https://app.clooveai.com/pay';
  return url;
}

export interface ClooveConfig {
  apiKey: string;
  webhookSecret: string;
  baseUrl: string;
  checkoutBaseUrl: string;
  enabled: boolean;
  testMode: boolean;
}

/** Raw HTTP client for the Cloove AI public API. Credentials come from admin settings. */
@Injectable()
export class ClooveClient {
  constructor(private readonly settings: SettingsService) {}

  async config(): Promise<ClooveConfig> {
    const providers = await this.settings.get('payments.providers');
    const cloove = providers.cloove || ({} as ClooveConfig);
    return {
      apiKey: cloove.apiKey || '',
      webhookSecret: cloove.webhookSecret || '',
      baseUrl: (cloove.baseUrl || 'https://api.clooveai.com').replace(/\/$/, ''),
      checkoutBaseUrl: normalizeCheckoutBaseUrl(cloove.checkoutBaseUrl),
      enabled: cloove.enabled !== false,
      testMode: !!cloove.testMode,
    };
  }

  private async client(): Promise<AxiosInstance> {
    const config = await this.config();
    if (!config.enabled || !config.apiKey) {
      throw new BadGatewayException('Cloove is not configured. Add the API key in Admin → Payment providers.');
    }
    return axios.create({
      baseURL: config.baseUrl,
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      timeout: 25000,
    });
  }

  async request<T = any>(
    method: Method,
    path: string,
    data?: any,
    options: { params?: Record<string, any>; idempotencyKey?: string } = {},
  ): Promise<T> {
    const client = await this.client();
    try {
      const res = await client.request({
        method,
        url: path,
        data,
        params: options.params,
        headers: options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : undefined,
      });
      return res.data;
    } catch (error) {
      throw new BadGatewayException(this.describe(error, 'Cloove request failed'));
    }
  }

  private describe(error: unknown, fallback: string) {
    if (axios.isAxiosError(error)) {
      const body = error.response?.data as { message?: string; error?: string } | undefined;
      const message = body?.message || body?.error;
      if (message) {
        const scope = /missing required scope:\s*([a-z0-9:_-]+)/i.exec(message)?.[1];
        if (scope) {
          return `Cloove API key is missing the "${scope}" scope. Add this scope to the key in Cloove, then try again.`;
        }
        if (/live_key_required/i.test(message)) {
          return 'Cloove needs a live key for payouts. Replace the test key in Admin → Payment providers.';
        }
        return `Cloove: ${message}`;
      }
      if (error.response?.status) return `Cloove request failed (${error.response.status})`;
    }
    return fallback;
  }

  // ---------------------------------------------------------------- health & wallet

  health() {
    return this.request('GET', '/v1/vox/health');
  }

  async walletBalance() {
    const res = await this.request('GET', '/v1/wallet/balance');
    return res?.data ?? res;
  }

  async depositAccounts() {
    const res = await this.request('GET', '/v1/wallet/deposit-accounts');
    return res?.data ?? res;
  }

  async payoutAccounts() {
    const res = await this.request('GET', '/v1/wallet/payout-accounts');
    return res?.data ?? [];
  }

  async listBanks(currency = 'NGN') {
    const res = await this.request('GET', '/v1/wallet/banks', undefined, { params: { currency } });
    const rows = res?.data ?? res ?? [];
    return (Array.isArray(rows) ? rows : []).map((b: any) => ({
      name: b.name || b.bankName || '',
      code: String(b.code || b.bankCode || ''),
      provider: b.provider,
    }));
  }

  resolveAccount(accountNumber: string, bankCode: string) {
    return this.request('POST', '/v1/wallet/payout-accounts/resolve', {
      account_number: accountNumber,
      bank_code: bankCode,
    });
  }

  addPayoutAccount(body: { bankName: string; accountNumber: string; accountName: string; bankCode?: string }, idempotencyKey?: string) {
    return this.request(
      'POST',
      '/v1/wallet/payout-accounts',
      {
        bank_name: body.bankName,
        account_number: body.accountNumber,
        account_name: body.accountName,
        bank_code: body.bankCode,
      },
      { idempotencyKey },
    );
  }

  async withdrawals(params: { page?: number; limit?: number } = {}) {
    const res = await this.request('GET', '/v1/wallet/withdrawals', undefined, { params });
    return res;
  }

  initiateWithdrawal(body: { amount: number; payoutAccountId: string }, idempotencyKey: string) {
    return this.request(
      'POST',
      '/v1/wallet/withdrawals',
      { amount: body.amount, payout_account_id: body.payoutAccountId },
      { idempotencyKey },
    );
  }

  // ---------------------------------------------------------------- funding & finance

  createWalletTopUpLink(body: {
    title: string;
    amount: number;
    description?: string;
    redirectUrl?: string;
    customer?: { name?: string; email?: string; phone_number?: string };
  }, idempotencyKey?: string) {
    return this.request(
      'POST',
      '/v1/payment-links/wallet/dynamic',
      {
        title: body.title,
        amount: body.amount,
        description: body.description,
        redirect_url: body.redirectUrl,
        customer: body.customer,
      },
      { idempotencyKey },
    );
  }

  async paymentLink(id: string) {
    const res = await this.request('GET', `/v1/payment-links/${encodeURIComponent(id)}`);
    return res?.data ?? res;
  }

  async listPaymentLinks(params: { page?: number; limit?: number; search?: string; status?: string } = {}) {
    const res = await this.request('GET', '/v1/payment-links', undefined, { params });
    return res;
  }

  async financeTransactions(params: { page?: number; limit?: number; status?: string; category?: string } = {}) {
    const res = await this.request('GET', '/v1/finance/transactions', undefined, { params });
    return res;
  }

  /** Public checkout endpoint: creates a one-off bank transfer account for a payment link. */
  async startBankTransfer(
    reference: string,
    body: { customerName: string; email?: string; phoneNumber?: string; amount?: number },
  ) {
    const config = await this.config();
    const client = axios.create({
      baseURL: config.baseUrl,
      headers: { 'Content-Type': 'application/json' },
      timeout: 25000,
    });
    try {
      const res = await client.post(`/api/checkout/${encodeURIComponent(reference)}/bank-transfer`, body);
      return res.data;
    } catch (error) {
      throw new BadGatewayException(this.describe(error, 'Could not start bank transfer'));
    }
  }

  /** Public checkout endpoint: returns the active bank transfer account and its amount/fee. */
  async checkoutPayment(reference: string, sessionId?: string) {
    const config = await this.config();
    const client = axios.create({
      baseURL: config.baseUrl,
      headers: { 'Content-Type': 'application/json' },
      timeout: 25000,
    });
    try {
      const res = await client.get(`/api/checkout/${encodeURIComponent(reference)}/check-payment`, {
        params: sessionId ? { session: sessionId } : undefined,
      });
      return res.data;
    } catch (error) {
      throw new BadGatewayException(this.describe(error, 'Could not check bank transfer'));
    }
  }

  // ---------------------------------------------------------------- webhooks

  /** Cloove signs `${t}.${rawBody}` with HMAC-SHA256 and sends `t=...,v1=...`. */
  async verifyWebhook(rawBody: Buffer | undefined, signatureHeader?: string, toleranceSeconds = 300) {
    const { webhookSecret } = await this.config();
    if (!rawBody || !signatureHeader || !webhookSecret) return false;
    const parts = new Map<string, string>();
    for (const part of signatureHeader.split(',')) {
      const index = part.indexOf('=');
      if (index > 0) parts.set(part.slice(0, index).trim(), part.slice(index + 1).trim());
    }
    const timestamp = Number(parts.get('t'));
    const providedHex = parts.get('v1');
    if (!Number.isInteger(timestamp) || !/^[a-f0-9]{64}$/i.test(providedHex || '')) return false;
    const age = Math.abs(Math.floor(Date.now() / 1000) - timestamp);
    if (age > toleranceSeconds) return false;
    const expected = createHmac('sha256', webhookSecret).update(`${timestamp}.`).update(rawBody).digest('hex');
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(providedHex!, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
