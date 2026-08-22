import { env } from "@/lib/env";

/**
 * Email is sent through a provider interface so the transport is swappable:
 * `console` locally (zero setup), `ethereal` for a real SMTP preview, `resend`
 * in production. The outbox worker is the only caller — nothing sends inline in
 * a request handler.
 */
export type EmailAttachment = {
  filename: string;
  content: Buffer;
  contentType?: string;
  /** Content-ID for inline embedding via `cid:` (half of clients block remote images). */
  cid?: string;
};

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
};

export type SendResult = { id: string; previewUrl?: string };

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<SendResult>;
}

let cached: EmailProvider | null = null;

/** Test-only hook to inject a provider (e.g. one that simulates an outage). */
export function __setEmailProviderForTests(provider: EmailProvider | null): void {
  cached = provider;
}

export async function getEmailProvider(): Promise<EmailProvider> {
  if (cached) return cached;
  switch (env.EMAIL_PROVIDER) {
    case "resend": {
      const { ResendProvider } = await import("@/server/email/providers/resend");
      cached = new ResendProvider();
      break;
    }
    case "ethereal": {
      const { EtherealProvider } = await import("@/server/email/providers/ethereal");
      cached = new EtherealProvider();
      break;
    }
    default: {
      const { ConsoleProvider } = await import("@/server/email/providers/console");
      cached = new ConsoleProvider();
    }
  }
  return cached;
}
