import { BadGatewayException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';
import { createHmac, timingSafeEqual } from 'crypto';

@Injectable()
export class PaystackService {
  private readonly client: AxiosInstance;
  private readonly secret: string;

  constructor(private readonly config: ConfigService) {
    this.secret = this.config.get<string>('PAYSTACK_SECRET_KEY', '');
    this.client = axios.create({
      baseURL: this.config.get<string>('PAYSTACK_BASE_URL', 'https://api.paystack.co'),
      headers: {
        Authorization: `Bearer ${this.secret}`,
        'Content-Type': 'application/json',
      },
      timeout: 20000,
    });
  }

  async initialize(params: {
    email: string;
    amountKobo: number;
    reference: string;
    callbackUrl?: string;
    metadata?: Record<string, unknown>;
  }) {
    try {
      const { data } = await this.client.post('/transaction/initialize', {
        email: params.email,
        amount: params.amountKobo,
        reference: params.reference,
        currency: 'NGN',
        callback_url: params.callbackUrl,
        metadata: params.metadata,
      });
      return data.data as {
        authorization_url: string;
        access_code: string;
        reference: string;
      };
    } catch (error) {
      throw new BadGatewayException(
        this.describe(error, 'Unable to initialize Paystack transaction'),
      );
    }
  }

  async verify(reference: string) {
    try {
      const { data } = await this.client.get(`/transaction/verify/${reference}`);
      return data.data as {
        status: string;
        reference: string;
        amount: number;
        currency: string;
        customer?: { email?: string };
        metadata?: Record<string, unknown>;
      };
    } catch (error) {
      throw new BadGatewayException(
        this.describe(error, 'Unable to verify Paystack transaction'),
      );
    }
  }

  private bankCache: { at: number; banks: { name: string; code: string }[] } | null = null;

  /** Nigerian banks Paystack can pay out to, cached for a day. */
  async listBanks() {
    if (this.bankCache && Date.now() - this.bankCache.at < 86_400_000) return this.bankCache.banks;
    try {
      const { data } = await this.client.get('/bank', { params: { country: 'nigeria', currency: 'NGN', perPage: 200 } });
      const banks = (data.data as { name: string; code: string; active: boolean }[])
        .filter((b) => b.active !== false)
        .map((b) => ({ name: b.name, code: b.code }))
        .sort((a, b) => a.name.localeCompare(b.name));
      this.bankCache = { at: Date.now(), banks };
      return banks;
    } catch (error) {
      throw new BadGatewayException(this.describe(error, 'Unable to load banks'));
    }
  }

  async resolveAccount(accountNumber: string, bankCode: string) {
    try {
      const { data } = await this.client.get('/bank/resolve', {
        params: { account_number: accountNumber, bank_code: bankCode },
      });
      return data.data as { account_number: string; account_name: string; bank_id: number };
    } catch (error) {
      throw new BadGatewayException(this.describe(error, 'Unable to resolve bank account'));
    }
  }

  async createTransferRecipient(params: { name: string; accountNumber: string; bankCode: string }) {
    try {
      const { data } = await this.client.post('/transferrecipient', {
        type: 'nuban',
        name: params.name,
        account_number: params.accountNumber,
        bank_code: params.bankCode,
        currency: 'NGN',
      });
      return data.data as { recipient_code: string };
    } catch (error) {
      throw new BadGatewayException(this.describe(error, 'Unable to create transfer recipient'));
    }
  }

  async initiateTransfer(params: { amountKobo: number; recipientCode: string; reference: string; reason?: string }) {
    try {
      const { data } = await this.client.post('/transfer', {
        source: 'balance',
        amount: params.amountKobo,
        recipient: params.recipientCode,
        reference: params.reference,
        reason: params.reason || 'Trovia withdrawal',
      });
      return data.data as { transfer_code: string; status: string; reference: string };
    } catch (error) {
      throw new BadGatewayException(this.describe(error, 'Unable to initiate transfer'));
    }
  }

  verifySignature(rawBody: Buffer | undefined, signature?: string) {
    if (!rawBody || !signature || !this.secret) return false;
    const hash = createHmac('sha512', this.secret).update(rawBody).digest('hex');
    const a = Buffer.from(hash);
    const b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private describe(error: unknown, fallback: string) {
    if (axios.isAxiosError(error)) {
      return (
        (error.response?.data as { message?: string } | undefined)?.message ??
        fallback
      );
    }
    return fallback;
  }
}
