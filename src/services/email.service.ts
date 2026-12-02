import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

export interface EmailSendResult {
  sent: boolean;
  configured: boolean;
  messageId?: string;
  error?: string;
}

export async function sendEmail(to: string, subject: string, html: string): Promise<EmailSendResult> {
  if (!env.smtpHost || !env.smtpUser || !env.smtpPass) {
    return {
      sent: false,
      configured: false,
      error: 'SMTP credentials are not configured in environment variables',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpSecure,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
    });

    const info = await transporter.sendMail({
      from: env.smtpFrom,
      to,
      subject,
      html,
    });

    return {
      sent: true,
      configured: true,
      messageId: info.messageId,
    };
  } catch (err) {
    return {
      sent: false,
      configured: true,
      error: err instanceof Error ? err.message : 'SMTP delivery failed',
    };
  }
}
