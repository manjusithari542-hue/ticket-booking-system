import { randomUUID } from "node:crypto";
import { log } from "@/lib/logger";
import type { EmailMessage, EmailProvider, SendResult } from "@/server/email/provider";

/**
 * Zero-setup transport for local dev and CI: logs the email metadata instead of
 * sending. The QR is still generated (and its byte size logged) so the whole
 * outbox path is exercised without a network or credentials.
 */
export class ConsoleProvider implements EmailProvider {
  readonly name = "console";

  async send(message: EmailMessage): Promise<SendResult> {
    const id = `console-${randomUUID()}`;
    log.info("email_console_dispatch", {
      to: message.to,
      subject: message.subject,
      attachments: message.attachments?.map((a) => ({
        filename: a.filename,
        bytes: a.content.length,
        cid: a.cid,
      })),
      providerMessageId: id,
    });
    return { id };
  }
}
