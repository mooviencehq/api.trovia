import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

type OtpPurpose = 'ACCOUNT_VERIFICATION' | 'PASSWORD_RESET' | string;

export type MailRow = [string, string];

export type ReceiptInput = {
  /** Recipient name shown in the greeting. */
  name?: string;
  /** payment = money in / paid out from the wallet; withdrawal = payout to a bank. */
  kind: 'payment' | 'withdrawal';
  /** Short title, e.g. "Wallet top-up" or "Withdrawal to GTBank". */
  title: string;
  /** Headline amount in naira. */
  amount: number;
  status?: string;
  reference?: string;
  date?: Date | string;
  method?: string;
  /** Amount breakdown lines, e.g. [["Workmanship (held in escrow)", "₦50,000"]]. */
  items?: { label: string; value: string }[];
  /** Extra detail rows, e.g. [["Job", "Fix kitchen sink"]]. */
  rows?: MailRow[];
  note?: string;
};

function esc(value: unknown) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function money(amount: number) {
  return `\u20a6${Math.round(Number(amount) || 0).toLocaleString('en-NG')}`;
}

function when(value?: Date | string) {
  const d = value ? new Date(value) : new Date();
  return d.toLocaleString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function statusColor(status?: string) {
  const s = (status || '').toUpperCase();
  if (s === 'SUCCESS' || s === 'PAID' || s === 'ACTIVE' || s === 'SENT') return { bg: '#e0f2f1', fg: '#006666' };
  if (s === 'FAILED' || s === 'CANCELLED') return { bg: '#fdecec', fg: '#b42318' };
  return { bg: '#fff4e5', fg: '#a15c07' };
}

/**
 * Sends account emails: one-time codes, notification notices and receipts.
 *
 * Email goes through an HTTP email API so no SMTP dependency is needed:
 *   MAIL_PROVIDER=resend  -> RESEND_API_KEY
 *   MAIL_PROVIDER=brevo   -> BREVO_API_KEY
 *   MAIL_PROVIDER=log     -> (default) message is written to the server log only
 * MAIL_FROM sets the sender, e.g. "Trovia <no-reply@trovia.app>".
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');

  constructor(private readonly config: ConfigService) {}

  async sendOtp(destination: string, code: string, purpose: OtpPurpose) {
    const ttl = this.config.get<number>('OTP_TTL_MINUTES', 10);
    const isEmail = destination.includes('@');
    const subject =
      purpose === 'PASSWORD_RESET'
        ? 'Reset your Trovia password'
        : 'Verify your Trovia account';
    const intro =
      purpose === 'PASSWORD_RESET'
        ? 'Use this code to reset your password.'
        : 'Use this code to verify your account.';

    if (!isEmail) {
      this.logger.log(`[SMS:${purpose}] ${destination} -> ${code}`);
      return;
    }

    const html = this.layout({
      subject,
      heading: purpose === 'PASSWORD_RESET' ? 'Reset your password' : 'Verify your account',
      intro,
      content: `<tr><td style="padding:8px 28px 16px"><div style="font-size:32px;letter-spacing:10px;font-weight:700;background:#e0f2f1;color:#006666;border-radius:12px;padding:16px;text-align:center">${esc(code)}</div></td></tr>
<tr><td style="padding:0 28px 28px;font-size:13px;color:#777382;line-height:1.6">This code expires in ${ttl} minutes. If you didn't request it, you can safely ignore this email.</td></tr>`,
    });
    const text = `${intro}\n\nYour code: ${code}\nIt expires in ${ttl} minutes. If you didn't request this, ignore this email.`;
    await this.sendEmail(destination, subject, html, text);
  }

  /** Asks a user to finish updating their account, listing what is still missing. */
  async sendProfileReminder(
    destination: string,
    opts: { name?: string; reasons: string[]; ctaUrl?: string },
  ) {
    if (!destination?.includes('@')) return;
    const subject = 'Finish updating your Trovia account';
    const list = opts.reasons
      .map(
        (r) => `<li style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#282433">${esc(r)}</li>`,
      )
      .join('');
    const ctaUrl = opts.ctaUrl || this.config.get<string>('FRONTEND_URL') || 'https://gettrovia.com.ng';
    const html = this.layout({
      subject,
      heading: 'Finish updating your account',
      intro: `${opts.name ? `Hi ${opts.name}, ` : 'Hi, '}your Trovia account is not complete yet. A complete account gets more trust, more matches and faster payouts.`,
      content: `<tr><td style="padding:4px 28px 16px"><div style="background:#f7fbfb;border:1px solid #d9eeec;border-radius:12px;padding:16px 20px">
<div style="font-size:12px;letter-spacing:.5px;text-transform:uppercase;color:#008080;font-weight:700;margin-bottom:10px">Still to do</div>
<ul style="margin:0;padding-left:18px">${list}</ul>
</div></td></tr>
<tr><td style="padding:4px 28px 24px"><a href="${esc(ctaUrl)}" style="display:inline-block;background:#008080;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 20px;border-radius:10px">Update my account</a></td></tr>
<tr><td style="padding:0 28px 20px;font-size:12px;color:#9a95a6;line-height:1.6">You are getting this email because your account is missing some details. You can switch off reminder emails in your notification settings.</td></tr>`,
    });
    const text = `${subject}\n\n${opts.name ? `Hi ${opts.name}, ` : 'Hi, '}your Trovia account is not complete yet.\n\nStill to do:\n${opts.reasons.map((r) => `- ${r}`).join('\n')}\n\nUpdate your account: ${ctaUrl}`;
    await this.sendEmail(destination, subject, html, text);
  }

  /** Sends a plain notification email inside the Trovia layout. */
  async sendNotice(
    destination: string,
    opts: { title: string; body: string; ctaLabel?: string; ctaUrl?: string },
  ) {
    if (!destination?.includes('@')) return;
    const body = (opts.body || '')
      .split(/\n+/)
      .filter(Boolean)
      .map((p) => `<p style="margin:0 0 12px">${esc(p)}</p>`)
      .join('');
    const cta =
      opts.ctaUrl && opts.ctaLabel
        ? `<tr><td style="padding:4px 28px 24px"><a href="${esc(opts.ctaUrl)}" style="display:inline-block;background:#008080;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 20px;border-radius:10px">${esc(opts.ctaLabel)}</a></td></tr>`
        : '';
    const html = this.layout({
      subject: opts.title,
      heading: opts.title,
      content: `<tr><td style="padding:6px 28px 20px;font-size:15px;line-height:1.6">${body}</td></tr>${cta}`,
    });
    const text = `${opts.title}\n\n${opts.body}${opts.ctaUrl && opts.ctaLabel ? `\n\n${opts.ctaLabel}: ${opts.ctaUrl}` : ''}`;
    await this.sendEmail(destination, opts.title, html, text);
  }

  /** Sends a payment or withdrawal receipt with the standard Trovia receipt layout. */
  async sendReceipt(destination: string, receipt: ReceiptInput) {
    if (!destination?.includes('@')) return;
    if (receipt.amount <= 0) return;
    const isWithdrawal = receipt.kind === 'withdrawal';
    const label = isWithdrawal ? 'Withdrawal receipt' : 'Payment receipt';
    const subject = `${label}: ${receipt.title} (${money(receipt.amount)})`;
    const badge = statusColor(receipt.status);
    const statusText = receipt.status ? String(receipt.status).toUpperCase() : 'SUCCESS';

    const items = (receipt.items || [])
      .map(
        (item) => `<tr>
  <td style="padding:9px 0;font-size:14px;color:#4b4658;border-bottom:1px solid #eef3f3">${esc(item.label)}</td>
  <td align="right" style="padding:9px 0;font-size:14px;font-weight:700;color:#282433;white-space:nowrap;border-bottom:1px solid #eef3f3">${esc(item.value)}</td>
</tr>`,
      )
      .join('');

    const allRows: MailRow[] = [];
    if (receipt.reference) allRows.push(['Reference', receipt.reference]);
    allRows.push(['Date', when(receipt.date)]);
    if (receipt.method) allRows.push(['Method', receipt.method]);
    if (receipt.rows) allRows.push(...receipt.rows);
    const rows = allRows
      .map(
        ([k, v]) => `<tr>
  <td style="padding:7px 0;font-size:13px;color:#777382">${esc(k)}</td>
  <td align="right" style="padding:7px 0;font-size:13px;color:#282433;font-weight:600;text-align:right;word-break:break-word">${esc(v)}</td>
</tr>`,
      )
      .join('');

    const html = this.layout({
      subject,
      heading: label,
      intro: `${receipt.name ? `Hi ${esc(receipt.name)}, ` : ''}here is your receipt. Keep it for your records.`,
      content: `
<tr><td style="padding:4px 28px 0">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f7fbfb;border:1px solid #d9eeec;border-radius:14px">
    <tr><td style="padding:20px 20px 8px">
      <div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#008080;font-weight:700">${esc(isWithdrawal ? 'Money sent to your bank' : 'Payment received')}</div>
      <div style="font-size:15px;font-weight:700;color:#282433;margin-top:6px">${esc(receipt.title)}</div>
      <div style="font-size:32px;font-weight:800;color:#282433;margin-top:8px">${money(receipt.amount)}</div>
      <div style="margin-top:10px"><span style="display:inline-block;background:${badge.bg};color:${badge.fg};font-size:11px;font-weight:700;letter-spacing:.5px;padding:4px 10px;border-radius:999px">${esc(statusText)}</span></div>
    </td></tr>
    ${
      items
        ? `<tr><td style="padding:12px 20px 4px"><table width="100%" cellpadding="0" cellspacing="0">${items}</table></td></tr>`
        : ''
    }
    <tr><td style="padding:8px 20px 18px"><table width="100%" cellpadding="0" cellspacing="0">${rows}</table></td></tr>
  </table>
</td></tr>
${receipt.note ? `<tr><td style="padding:14px 28px 0;font-size:13px;color:#777382;line-height:1.6">${esc(receipt.note)}</td></tr>` : ''}
<tr><td style="padding:20px 28px 12px;font-size:12px;color:#9a95a6;line-height:1.6">This is an automatic receipt for your Trovia account. If you have a question about it, reply to this email or contact support.</td></tr>`,
    });

    const textLines = [
      subject,
      receipt.name ? `Hi ${receipt.name},` : '',
      '',
      `${label}: ${receipt.title} — ${money(receipt.amount)} (${statusText})`,
      ...(receipt.items || []).map((i) => `${i.label}: ${i.value}`),
      ...allRows.map(([k, v]) => `${k}: ${v}`),
      receipt.note || '',
    ].filter((l) => l !== undefined);
    await this.sendEmail(destination, subject, html, textLines.join('\n'));
  }

  /** Sends an email through the configured provider (resend, brevo, or log). */
  async sendEmail(destination: string, subject: string, html: string, text?: string) {
    if (!destination?.includes('@')) return;
    const provider = (this.config.get<string>('MAIL_PROVIDER') || 'log').toLowerCase();
    const from = this.config.get<string>('MAIL_FROM', 'Trovia <no-reply@trovia.app>');
    try {
      if (provider === 'resend') {
        await axios.post(
          'https://api.resend.com/emails',
          { from, to: [destination], subject, html, text: text || subject },
          { headers: { Authorization: `Bearer ${this.config.get('RESEND_API_KEY')}` }, timeout: 10000 },
        );
        return;
      }
      if (provider === 'brevo') {
        const match = /^(.*)<(.+)>$/.exec(from);
        await axios.post(
          'https://api.brevo.com/v3/smtp/email',
          {
            sender: match ? { name: match[1].trim(), email: match[2].trim() } : { email: from },
            to: [{ email: destination }],
            subject,
            htmlContent: html,
            textContent: text || subject,
          },
          { headers: { 'api-key': this.config.get('BREVO_API_KEY') }, timeout: 10000 },
        );
        return;
      }
      this.logger.log(`[EMAIL] ${destination} -> ${subject}`);
    } catch (err) {
      const detail = (err as any)?.response?.data;
      const reason = detail?.message ?? detail?.error ?? (detail ? JSON.stringify(detail) : '');
      this.logger.error(
        `Failed to send email to ${destination}: ${(err as Error).message}${reason ? ` (${reason})` : ''}`,
      );
    }
  }

  /** Branded Trovia email shell used by every account email. */
  private layout(opts: { subject: string; heading: string; intro?: string; content: string }) {
    return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${esc(opts.subject)}</title></head>
<body style="margin:0;background:#f0fdfa;font-family:Arial,Helvetica,sans-serif;color:#282433">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#f0fdfa"><tr><td align="center" style="padding:32px 16px">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width:560px;background:#ffffff;border-radius:16px;border:1px solid #ccece8;overflow:hidden">
  <tr><td style="padding:26px 28px 18px;border-bottom:1px solid #eef3f3">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>
      <td style="font-size:20px;font-weight:800;color:#008080;letter-spacing:-.3px">Trovia</td>
      <td align="right" style="font-size:11px;color:#9a95a6;letter-spacing:.5px;text-transform:uppercase">Trusted local pros</td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:22px 28px 6px"><h1 style="margin:0;font-size:20px;font-weight:700;color:#282433">${esc(opts.heading)}</h1></td></tr>
  ${opts.intro ? `<tr><td style="padding:6px 28px 14px;font-size:15px;line-height:1.6;color:#4b4658">${esc(opts.intro)}</td></tr>` : ''}
  ${opts.content}
  <tr><td style="padding:16px 28px 22px;border-top:1px solid #eef3f3;font-size:12px;color:#9a95a6;line-height:1.6">Trovia &middot; Find trusted local pros and artisans.<br/>You received this email because you have a Trovia account.</td></tr>
</table>
</td></tr></table></body></html>`;
  }
}
