import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Box Office — Ticket Booking",
  description: "Book seats from a live map. Holds, waitlist, QR tickets.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
