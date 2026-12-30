/**
 * Every platform setting an admin can change, with its default. A key missing from the
 * platform_settings table falls back to the value here, so the app works on an empty database.
 */
export const SETTING_DEFAULTS = {
  /** Monthly price in naira per paid plan (matches the public pricing page). */
  'plans.prices': { PROFESSIONAL: 2000, BUSINESS: 5000 } as Record<string, number>,
  /** Job applications a worker on the free plan can send per calendar month. */
  'plans.freeApplicationLimit': 5,
  /** Days a new worker spends on a free trial of the trial plan before dropping to the free plan. */
  'plans.trialDays': 7,
  /** Share of a released escrow kept by the platform. Paid plans get the reduced rate. */
  'fees.commissionRate': 0.05,
  'fees.reducedCommissionRate': 0.03,
  /** Price in naira to promote a job, by visibility. */
  'fees.promotionPrices': { FEATURED: 3000, URGENT: 2000, SPONSORED: 5000 } as Record<string, number>,
  'fees.promotionDays': 7,
  /** Extra fee in naira when a client asks a Trovia agent to monitor a job. */
  'fees.agentFee': 5000,
  /** Days before the same user gets another "finish your account" reminder email. */
  'profiles.reminderDays': 7,
  /** Smallest wallet top-up and withdrawal, in naira. */
  'payments.minimumDeposit': 100,
  'payments.minimumWithdrawal': 1000,
  /** Bank account where users transfer money for manual wallet top-ups. */
  'payments.receivingAccount': { bankName: '', accountNumber: '', accountName: '' } as { bankName: string; accountNumber: string; accountName: string },
  /** Which payment adapter handles wallet funding and withdrawals: cloove, paystack or manual. */
  'payments.activeProvider': 'cloove',
  /** Payment provider credentials and switches. Secrets are masked when read by admins. */
  'payments.providers': {
    cloove: {
      apiKey: '',
      webhookSecret: '',
      baseUrl: 'https://api.clooveai.com',
      checkoutBaseUrl: 'https://app.clooveai.com/pay',
      enabled: true,
      testMode: false,
    },
    paystack: { enabled: true },
    manual: { enabled: true },
  } as {
    cloove: { apiKey: string; webhookSecret: string; baseUrl: string; checkoutBaseUrl: string; enabled: boolean; testMode: boolean };
    paystack: { enabled: boolean };
    manual: { enabled: boolean };
  },
  /** Maximum distance, in km, between a user's GPS fix and the community they pick. */
  'locations.verificationRadiusKm': 25,
  /** Default search radius for nearby jobs. */
  'locations.defaultJobRadiusKm': 10,
  /** Weights used to rank workers for a job and jobs for a worker. */
  'matching.weights': { skill: 25, state: 30, lga: 20, community: 25, available: 10, rating: 5 } as Record<string, number>,
  'matching.minimumScore': 1,
  /** New jobs need admin approval before they go live. */
  'moderation.requireJobApproval': false,
  /** Words that flag a job or message for review. */
  'moderation.blockedWords': [] as string[],
  /** Sign-in rules. */
  'auth.requireEmailVerification': true,
  'auth.allowSelfRegistration': true,
  /** Notification types sent to everyone unless they opt out. */
  'notifications.defaults': { JOB_ALERT: true, APPLICATION: true, MESSAGE: true, PAYMENT: true, REVIEW: true, VERIFICATION: true, SYSTEM: true } as Record<string, boolean>,
  /** External job feeds. */
  'integrations.autoSyncHours': 24,
};

export type SettingKey = keyof typeof SETTING_DEFAULTS;
