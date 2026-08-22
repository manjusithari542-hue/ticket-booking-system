/**
 * HTML emails: table-based layout, inline CSS, a plain-text alternative, and the
 * QR referenced as `cid:qr` (inline attachment) because half of all clients
 * block remote images. Well under the 102KB Gmail clipping threshold.
 */
const BRAND_INK = "#1a1a1a";
const BRAND_RED = "#b3122b";
const PAPER = "#faf7f1";

function shell(title: string, inner: string): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${title}</title></head>
<body style="margin:0;padding:0;background:${PAPER};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER};padding:24px 0;">
<tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #e2ddd3;border-radius:8px;overflow:hidden;font-family:Georgia,'Times New Roman',serif;">
<tr><td style="background:${BRAND_INK};padding:18px 28px;">
<span style="color:#fff;font-size:18px;letter-spacing:3px;text-transform:uppercase;">Box&nbsp;Office</span>
</td></tr>
${inner}
<tr><td style="padding:18px 28px;border-top:1px solid #e2ddd3;color:#8a8478;font-size:12px;font-family:Arial,sans-serif;">
This ticket is bound to your account. Present the QR at the door.
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

export type BookingEmailData = {
  name: string;
  bookingRef: string;
  showTitle: string;
  venueName: string;
  city: string;
  whenLabel: string;
  seats: { label: string; category: string; priceLabel: string }[];
  totalLabel: string;
};

export function renderBookingConfirmed(d: BookingEmailData): {
  subject: string;
  html: string;
  text: string;
} {
  const rows = d.seats
    .map(
      (s) =>
        `<tr><td style="padding:6px 0;font-size:15px;">${s.label} <span style="color:#8a8478;font-size:13px;">${s.category}</span></td><td align="right" style="padding:6px 0;font-family:'Courier New',monospace;font-size:14px;">${s.priceLabel}</td></tr>`,
    )
    .join("");

  const inner = `
<tr><td style="padding:28px 28px 8px;">
<div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:${BRAND_RED};font-family:Arial,sans-serif;">Booking confirmed</div>
<h1 style="margin:8px 0 4px;font-size:26px;color:${BRAND_INK};">${d.showTitle}</h1>
<div style="color:#5b564d;font-size:15px;">${d.venueName} · ${d.city}</div>
<div style="color:#5b564d;font-size:15px;">${d.whenLabel}</div>
</td></tr>
<tr><td align="center" style="padding:16px 28px;">
<img src="cid:qr" width="200" height="200" alt="Ticket QR code" style="display:block;border:1px solid #e2ddd3;border-radius:8px;"/>
<div style="margin-top:10px;font-family:'Courier New',monospace;font-size:18px;letter-spacing:2px;color:${BRAND_INK};">${d.bookingRef}</div>
</td></tr>
<tr><td style="padding:8px 28px 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e2ddd3;">
${rows}
<tr><td style="padding:10px 0 0;border-top:1px solid #e2ddd3;font-size:15px;">Total</td>
<td align="right" style="padding:10px 0 0;border-top:1px solid #e2ddd3;font-family:'Courier New',monospace;font-weight:bold;">${d.totalLabel}</td></tr>
</table>
</td></tr>`;

  const text = [
    `Booking confirmed — ${d.showTitle}`,
    `${d.venueName}, ${d.city}`,
    d.whenLabel,
    ``,
    `Booking reference: ${d.bookingRef}`,
    `Seats: ${d.seats.map((s) => `${s.label} (${s.category}) ${s.priceLabel}`).join(", ")}`,
    `Total: ${d.totalLabel}`,
    ``,
    `Present the QR code (attached) at the door.`,
  ].join("\n");

  return { subject: `Your tickets for ${d.showTitle} — ${d.bookingRef}`, html: shell("Booking confirmed", inner), text };
}

export type OfferEmailData = {
  name: string;
  showTitle: string;
  categoryName: string;
  venueName: string;
  whenLabel: string;
  seatLabel: string;
  priceLabel: string;
  expiresLabel: string;
  offerUrl: string;
};

export function renderWaitlistOffer(d: OfferEmailData): {
  subject: string;
  html: string;
  text: string;
} {
  const inner = `
<tr><td style="padding:28px 28px 8px;">
<div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:${BRAND_RED};font-family:Arial,sans-serif;">A seat opened up</div>
<h1 style="margin:8px 0 4px;font-size:26px;color:${BRAND_INK};">${d.showTitle}</h1>
<div style="color:#5b564d;font-size:15px;">${d.venueName}</div>
<div style="color:#5b564d;font-size:15px;">${d.whenLabel}</div>
</td></tr>
<tr><td style="padding:8px 28px;">
<p style="font-size:15px;color:#333;">Hi ${d.name}, a <b>${d.categoryName}</b> seat (<b>${d.seatLabel}</b>) is being held for you at ${d.priceLabel}. This offer is yours until <b>${d.expiresLabel}</b>, then it passes to the next person in line.</p>
</td></tr>
<tr><td align="center" style="padding:8px 28px 28px;">
<a href="${d.offerUrl}" style="display:inline-block;background:${BRAND_RED};color:#fff;text-decoration:none;padding:14px 28px;border-radius:6px;font-family:Arial,sans-serif;font-size:16px;">Complete your booking</a>
</td></tr>`;

  const text = [
    `A ${d.categoryName} seat opened up for ${d.showTitle}.`,
    `Seat ${d.seatLabel} is held for you at ${d.priceLabel} until ${d.expiresLabel}.`,
    ``,
    `Complete your booking: ${d.offerUrl}`,
  ].join("\n");

  return { subject: `A seat opened up for ${d.showTitle} — claim it by ${d.expiresLabel}`, html: shell("Waitlist offer", inner), text };
}
