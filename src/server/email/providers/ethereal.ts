import nodemailer, { type Transporter } from "nodemailer";
import { env } from "@/lib/env";
import { log } from "@/lib/logger";
import type { EmailMessage, EmailProvider, SendResult } from "@/server/email/provider";

/**
 * Ethereal — a throwaway SMTP inbox. Real send, no real delivery; the log prints
 * a preview URL where the rendered email (with the inline QR) can be inspected.
 * Uses ETHEREAL_USER/PASS if set, otherwise creates a test account on first use.
 */
export class EtherealProvider implements EmailProvider {
  readonly name = "ethereal";
  private transporter: Transporter | null = null;

  private async getTransporter(): Promise<Transporter> {
    if (this.transporter) return this.transporter;
    let user = env.ETHEREAL_USER;
    let pass = env.ETHEREAL_PASS;
    if (!user || !pass) {
      const account = await nodemailer.createTestAccount();
      user = account.user;
      pass = account.pass;
      log.info("ethereal_account_created", { user });
    }
    this.transporter = nodemailer.createTransport({
      host: "smtp.ethereal.email",
      port: 587,
      secure: false,
      auth: { user, pass },
    });
    return this.transporter;
  }

  async send(message: EmailMessage): Promise<SendResult> {
    const transporter = await this.getTransporter();
    const info = await transporter.sendMail({
      from: env.EMAIL_FROM,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      attachments: message.attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
        cid: a.cid, // inline via cid:
      })),
    });
    const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;
    log.info("email_ethereal_sent", { messageId: info.messageId, previewUrl });
    return { id: info.messageId, previewUrl };
  }
}
