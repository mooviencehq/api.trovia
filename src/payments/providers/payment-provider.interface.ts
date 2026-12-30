import { Wallet } from '../../entities';

export type ProviderId = 'cloove' | 'paystack' | 'manual';

export interface FundingCustomer {
  name?: string;
  email?: string;
  phone?: string;
}

export interface FundingParams {
  /** Our internal transaction reference. Also sent as the provider idempotency key. */
  reference: string;
  amount: number;
  currency: string;
  title: string;
  description?: string;
  customer?: FundingCustomer;
  redirectUrl?: string;
  metadata?: Record<string, unknown>;
}

export interface FundingCheckout {
  /** Provider-side reference/id used later to verify the payment. */
  providerReference: string;
  /** Hosted checkout URL to send the user to, when the provider has one. */
  checkoutUrl?: string;
  /** Provider's human reference shown on statements/receipts. */
  providerDisplayReference?: string;
}

export interface FundingBankTransfer {
  bankName: string;
  accountNumber: string;
  accountName?: string;
  bankCode?: string;
  expiresAt?: string;
  /** Exact amount to send, when it differs from the wallet credit because of a transfer fee. */
  amount?: number;
  fee?: number;
}

export type FundingState = 'PENDING' | 'SUCCESS' | 'FAILED';

export interface FundingStatus {
  status: FundingState;
  amount?: number;
  providerReference?: string;
  raw?: any;
}

export interface ProviderBank {
  name: string;
  code: string;
}

export interface ResolvedAccount {
  accountNumber: string;
  accountName: string;
  bankCode?: string;
}

export interface PayoutAccountParams {
  bankName: string;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  /** Existing payout account stored on the wallet, if it belongs to this provider. */
  existingPayoutAccountId?: string;
}

export interface PayoutAccountResult {
  payoutAccountId: string;
  accountName: string;
}

export interface WithdrawalParams {
  reference: string;
  amount: number;
  currency: string;
  payoutAccountId?: string;
  /** Paystack-style details, used when no payout account id is stored. */
  recipientCode?: string;
}

export interface WithdrawalResult {
  providerRef: string;
  status: FundingState;
  raw?: any;
}

/**
 * Contract for every payment processor. Wallets and transactions stay in our own database,
 * so changing the active adapter never moves user balances or history.
 */
export interface PaymentProviderAdapter {
  readonly id: ProviderId;
  isConfigured(): Promise<boolean>;
  createFunding(params: FundingParams): Promise<FundingCheckout>;
  /** Providers that support a one-off bank transfer account for a payment link. */
  createBankTransfer?(params: {
    reference: string;
    providerReference: string;
    displayReference?: string;
    amount?: number;
    customer?: FundingCustomer;
  }): Promise<FundingBankTransfer>;
  verifyFunding(
    providerReference: string,
    context?: { displayReference?: string; reference?: string },
  ): Promise<FundingStatus>;
  listBanks(): Promise<ProviderBank[]>;
  resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount>;
  ensurePayoutAccount(wallet: Wallet, params: PayoutAccountParams): Promise<PayoutAccountResult>;
  initiateWithdrawal(params: WithdrawalParams): Promise<WithdrawalResult>;
}
