import nodemailer, { type Transporter } from 'nodemailer';

const SINGLE_EMAIL_RE = /^[^\s@<>,;:"'()[\]\\]+@[^\s@<>,;:"'()[\]\\]+\.[^\s@<>,;:"'()[\]\\]+$/;

/** Strip CR/LF/NUL bytes to block SMTP header & command injection. */
export function sanitizeEmailHeader(val: string): string {
  return String(val ?? '').replace(/[\r\n\0]+/g, ' ').trim();
}

/**
 * Validate recipients strictly as bare email addresses (no RFC 5322 comments,
 * angle-bracket group tricks, semicolons, quotes, or CRLF sequences).
 */
export function normalizeSafeRecipients(to: string | string[]): string[] {
  const rawList = Array.isArray(to) ? to : String(to ?? '').split(',');
  const clean: string[] = [];

  for (const item of rawList) {
    const raw = String(item ?? '');
    if (/[\r\n\0]/.test(raw)) {
      throw new Error('Invalid control characters in recipient email address.');
    }
    const candidate = raw.trim();
    if (!candidate) continue;
    if (!SINGLE_EMAIL_RE.test(candidate)) {
      throw new Error(`Invalid or unsafe recipient address format: "${candidate.slice(0, 64)}"`);
    }
    clean.push(candidate);
  }

  if (clean.length === 0) {
    throw new Error('At least one valid recipient email address is required.');
  }
  return clean;
}

/**
 * Enforce TLS v1.2+ certificate validation by default; only permit self-signed
 * certs when explicitly opted in on a loopback MTA host.
 */
export function resolveSmtpTlsOptions(
  host: string,
  allowSelfSignedEnv = process.env.SMTP_ALLOW_SELF_SIGNED
) {
  const isLoopback = ['127.0.0.1', 'localhost', '::1'].includes(host.toLowerCase().trim());
  const allowSelfSigned = allowSelfSignedEnv === 'true' && isLoopback;
  return {
    minVersion: 'TLSv1.2' as const,
    rejectUnauthorized: !allowSelfSigned,
  };
}

let transporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (!transporter) {
    const host = sanitizeEmailHeader(process.env.SMTP_HOST || '127.0.0.1') || '127.0.0.1';
    const port = Number(process.env.SMTP_PORT || '25');
    const user = process.env.SMTP_USER || '';
    const pass = process.env.SMTP_PASS || '';

    transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: user ? { user, pass } : undefined,
      disableFileAccess: true,
      disableUrlAccess: true,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      tls: resolveSmtpTlsOptions(host),
    });
  }
  return transporter;
}

export async function sendMail(opts: {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  fromName?: string;
  fromAddress?: string;
}): Promise<{ sent: boolean; error?: string }> {
  const defaultFrom = sanitizeEmailHeader(
    process.env.SMTP_FROM || 'The Safety Alchemist <reports@safetyalchemist.com>'
  );

  try {
    const recipients = normalizeSafeRecipients(opts.to);
    const from =
      opts.fromName && opts.fromAddress
        ? {
            name: sanitizeEmailHeader(opts.fromName).replace(/"/g, ''),
            address: normalizeSafeRecipients(opts.fromAddress)[0],
          }
        : defaultFrom;

    await getTransporter().sendMail({
      from,
      to: recipients,
      subject: sanitizeEmailHeader(opts.subject),
      text: opts.text,
      html: opts.html,
      signal: AbortSignal.timeout(12000),
    });
    return { sent: true };
  } catch (err: any) {
    console.warn(
      '[email] Failed to send via SMTP (' + (process.env.SMTP_HOST || '127.0.0.1') + '):',
      err?.message || err
    );
    return { sent: false, error: err?.message || String(err) };
  }
}
