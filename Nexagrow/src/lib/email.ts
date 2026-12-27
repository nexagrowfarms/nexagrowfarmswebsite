import { after } from 'next/server';
import { BRAND } from '@/lib/brand';

const RESEND_API_URL = 'https://api.resend.com/emails';

export const inbox = {
  orders: 'orders@' + BRAND.domain,
  support: 'support@' + BRAND.domain,
  finance: 'finance@' + BRAND.domain,
  security: 'security@' + BRAND.domain,
};

// The default sender remains the configured password-reset address.
type Sender = keyof typeof inbox;
interface Message {
  sender?: Sender;
  replyTo?: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}

export async function sendEmail(message: Message, idempotencyKey?: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('RESEND_API_KEY is not configured');
  }

  const { sender, replyTo, to, ...content } = message;
  const fromEmail = sender ? `${BRAND.name} <${inbox[sender]}>` :
    process.env.EMAIL_FROM?.trim() || `${BRAND.name} <onboarding@resend.dev>`;

  const body = JSON.stringify({
    ...content, from: fromEmail, to: [to],
    reply_to: replyTo ?? (sender ? inbox[sender] : inbox.support),
  });
  // Only retry a send when Resend can recognise the same message.
  const attempts = idempotencyKey ? 3 : 1;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let response: Response;
    try {
      response = await fetch(RESEND_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body,
        signal: AbortSignal.timeout(4000),
      });
    } catch {
      if (attempt === attempts) throw Error('Email provider unavailable');
      continue;
    }
    if (response.ok) return;
    if (attempt === attempts || (response.status < 500 && response.status !== 429)) {
      throw Error(`Resend API error (${response.status})`);
    }
    await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
  }
}

export function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

interface Notice {
  sender: Sender;
  to: string;
  replyTo?: string;
  title: string;
  lines: string[];
  link?: { path: string; label: string };
}

// Schedule after the database write. Keep provider failures separate from the business action.
export function scheduleNotice(key: string, notice: Notice) {
  if (process.env.VERCEL_ENV === 'preview') return;
  if (!process.env.RESEND_API_KEY?.trim()) {
    console.error('[Email] Missing Resend configuration');
    return;
  }
  after(async () => {
    const { title, lines, link, ...envelope } = notice;
    const text = [BRAND.name, title, ...lines, link && link.label + ': ' + BRAND.url + link.path]
      .filter(Boolean).join('\n\n');
    const html = `<div style="max-width:560px;margin:auto;font:16px/1.5 Arial,sans-serif;color:#183829">
      <p>${escapeHtml(BRAND.name)}</p><h1 style="font-size:22px">${escapeHtml(title)}</h1>
      ${lines.map(line => `<p style="white-space:pre-line">${escapeHtml(line)}</p>`).join('')}
      ${link ? `<p><a href="${BRAND.url}${link.path}">${escapeHtml(link.label)}</a></p>` : ''}
    </div>`;
    try {
      await sendEmail({ ...envelope, text, html, subject: BRAND.shortName + ' · ' + title }, key);
    } catch {
      console.error('[Email] Delivery failed', { event: key.split('/')[0], sender: notice.sender });
    }
  });
}

export async function sendPasswordResetEmail(toEmail: string, resetUrl: string): Promise<void> {
  const subject = `Reset your ${BRAND.shortName} password`;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1f2937;">
      <h2 style="color: #26473c; margin-bottom: 16px;">Reset your password</h2>
      <p style="line-height: 1.6; margin-bottom: 16px;">
        We received a request to reset or set a password for your ${BRAND.name} account.
        Click the button below to choose a new password. This link expires in 30 minutes.
      </p>
      <p style="margin: 24px 0;">
        <a
          href="${resetUrl}"
          style="display: inline-block; background-color: #2f6f4e; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 600;"
        >
          Reset Password
        </a>
      </p>
      <p style="font-size: 13px; color: #6b7280; line-height: 1.5;">
        If the button doesn&apos;t work, copy and paste this link into your browser:<br />
        <a href="${resetUrl}" style="color: #2f6f4e; word-break: break-all;">${resetUrl}</a>
      </p>
      <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
      <p style="font-size: 12px; color: #9ca3af;">
        If you didn&apos;t request this email, you can safely ignore it. Your password will not be changed.
      </p>
    </div>
  `;

  const text = [
    `Reset your ${BRAND.name} password`,
    '',
    'We received a request to reset or set a password for your account.',
    'Open the link below within 30 minutes to choose a new password:',
    resetUrl,
    '',
    'If you did not request this, you can safely ignore this email.',
  ].join('\n');

  await sendEmail({ to: toEmail, subject, html, text });
}
