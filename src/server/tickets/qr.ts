import QRCode from "qrcode";
import { env } from "@/lib/env";
import { signBookingRef } from "@/server/tickets/token";

/** The scannable URL a ticket QR points at — the signed token in the path. */
export function ticketUrl(bookingRef: string): string {
  return `${env.APP_BASE_URL}/t/${signBookingRef(bookingRef)}`;
}

/** QR as a PNG buffer, generated server-side, for inline email attachment. */
export function generateQrPng(data: string): Promise<Buffer> {
  return QRCode.toBuffer(data, {
    type: "png",
    errorCorrectionLevel: "M",
    margin: 1,
    width: 320,
    color: { dark: "#0e1116ff", light: "#ffffffff" },
  });
}

/** QR as a data: URL, for rendering the ticket stub in the browser. */
export function generateQrDataUrl(data: string): Promise<string> {
  return QRCode.toDataURL(data, { errorCorrectionLevel: "M", margin: 1, width: 320 });
}
