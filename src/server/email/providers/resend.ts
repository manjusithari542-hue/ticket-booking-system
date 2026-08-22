import { Resend } from "resend";
import { env } from "@/lib/env";
import type { EmailMessage, EmailProvider, SendResult } from "@/server/email/provider";

/**
 * Production transport. Resend takes attachments as base64 content; the QR is
 * attached and referenced by cid in the HTML. Requires RESEND_API_KEY.
 */
export class ResendProvider implements EmailProvider {
  readonly name = "resend";
  private client: Resend;

  constructor() {
    if (!env.RESEND_API_KEY) {
      throw new Error("EMAIL_PROVIDER=resend but RESEND_API_KEY is not set");
    }
    this.client = new Resend(env.RESEND_API_KEY);
  }

  async send(message: EmailMessage): Promise<SendResult> {
    const { data, error } = await this.client.emails.send({
      from: env.EMAIL_FROM,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      attachments: message.attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
        contentId: a.cid,
      })),
    });
    if (error) throw new Error(`Resend error: ${error.message}`);
    return { id: data?.id ?? "resend-unknown" };
  }
}
