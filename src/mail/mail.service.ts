import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

type OtpPurpose = 'ACCOUNT_VERIFICATION' | 'PASSWORD_RESET' | string;

/**
 * Delivers one-time codes.
 *
 * Email goes through an HTTP email API so no SMTP dependency is needed:
 *   MAIL_PROVIDER=resend  -> RESEND_API_KEY
 *   MAIL_PROVIDER=brevo   -> BREVO_API_KEY
 *   MAIL_PROVIDER=log     -> (default) code is written to the server log only
 * MAIL_FROM sets the sender, e.g. "Trovia <no-reply@trovia.app>".
 *
 * SMS is not wired to a provider yet; phone codes are logged.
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

    const html = this.template(intro, code, ttl);
    const text = `${intro}\n\nYour code: ${code}\nIt expires in ${ttl} minutes. If you didn't request this, ignore this email.`;
    await this.sendEmail(destination, subject, html, text);
  }

  /** Sends a generic email through the configured provider (resend, brevo, or log). */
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

  private template(intro: string, code: string, ttl: number) {
    return `<!doctype html><html><body style="margin:0;background:#f0fdfa;font-family:Arial,sans-serif;color:#282433">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="100%" style="max-width:460px;background:#fff;border-radius:16px;border:1px solid #ccece8" cellpadding="0" cellspacing="0">
<tr><td style="padding:28px 28px 8px"><div style="font-size:20px;font-weight:700;color:#008080">Trovia</div></td></tr>
<tr><td style="padding:8px 28px;font-size:15px;line-height:1.6">${intro}</td></tr>
<tr><td style="padding:12px 28px"><div style="font-size:32px;letter-spacing:10px;font-weight:700;background:#e0f2f1;color:#006666;border-radius:12px;padding:16px;text-align:center">${code}</div></td></tr>
<tr><td style="padding:8px 28px 28px;font-size:13px;color:#777382;line-height:1.6">This code expires in ${ttl} minutes. If you didn't request it, you can safely ignore this email.</td></tr>
</table></td></tr></table></body></html>`;
  }
}
