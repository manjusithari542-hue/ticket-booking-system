import type { OutboxEvent } from "@prisma/client";
import { prisma } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { getEmailProvider, type SendResult } from "@/server/email/provider";
import { renderBookingConfirmed, renderWaitlistOffer } from "@/server/email/templates";
import { generateQrPng, ticketUrl } from "@/server/tickets/qr";

/** Dispatch an outbox event to its handler. Throws on any failure so the worker
 * can retry / dead-letter. */
export async function handleOutboxEvent(event: OutboxEvent): Promise<SendResult> {
  switch (event.type) {
    case "booking.confirmed":
      return handleBookingConfirmed(event);
    case "waitlist.offer":
      return handleWaitlistOffer(event);
    default:
      throw new Error(`unknown outbox event type: ${event.type}`);
  }
}

async function handleBookingConfirmed(event: OutboxEvent): Promise<SendResult> {
  const { bookingId } = event.payload as { bookingId: string };
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      user: true,
      show: { include: { venue: true } },
      seats: { include: { showSeat: { include: { category: true } } } },
    },
  });
  if (!booking) throw new Error(`booking ${bookingId} not found`);

  const tz = booking.show.venue.timezone;
  const data = {
    name: booking.user.name,
    bookingRef: booking.bookingRef,
    showTitle: booking.show.title,
    venueName: booking.show.venue.name,
    city: booking.show.venue.city,
    whenLabel: formatInZone(booking.show.startsAt, tz),
    seats: booking.seats.map((s) => ({
      label: s.seatLabel,
      category: s.showSeat.category.name,
      priceLabel: formatMoney(s.priceMinor, booking.currency),
    })),
    totalLabel: formatMoney(booking.totalMinor, booking.currency),
  };

  const png = await generateQrPng(ticketUrl(booking.bookingRef));
  const email = renderBookingConfirmed(data);
  const provider = await getEmailProvider();
  return provider.send({
    to: booking.user.email,
    subject: email.subject,
    html: email.html,
    text: email.text,
    attachments: [{ filename: "ticket.png", content: png, contentType: "image/png", cid: "qr" }],
  });
}

async function handleWaitlistOffer(event: OutboxEvent): Promise<SendResult> {
  const { entryId } = event.payload as { entryId: string };
  const entry = await prisma.waitlistEntry.findUnique({
    where: { id: entryId },
    include: {
      user: true,
      category: true,
      show: { include: { venue: true } },
    },
  });
  if (!entry || !entry.offerToken || !entry.offeredShowSeatId || !entry.offerExpiresAt) {
    throw new Error(`waitlist entry ${entryId} is not in an offered state`);
  }
  const showSeat = await prisma.showSeat.findUnique({
    where: { id: entry.offeredShowSeatId },
    include: { seat: true },
  });
  if (!showSeat) throw new Error(`offered seat ${entry.offeredShowSeatId} not found`);

  const tz = entry.show.venue.timezone;
  const email = renderWaitlistOffer({
    name: entry.user.name,
    showTitle: entry.show.title,
    categoryName: entry.category.name,
    venueName: entry.show.venue.name,
    whenLabel: formatInZone(entry.show.startsAt, tz),
    seatLabel: `${showSeat.seat.rowLabel}${showSeat.seat.seatNumber}`,
    priceLabel: formatMoney(showSeat.priceMinor, showSeat.currency),
    expiresLabel: formatInZone(entry.offerExpiresAt, tz),
    offerUrl: `${process.env.APP_BASE_URL ?? ""}/offers/${entry.offerToken}`,
  });

  const provider = await getEmailProvider();
  return provider.send({
    to: entry.user.email,
    subject: email.subject,
    html: email.html,
    text: email.text,
  });
}
