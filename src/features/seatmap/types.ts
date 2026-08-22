export type SeatStatus = "AVAILABLE" | "HELD" | "BOOKED";

export type Seat = {
  showSeatId: string;
  seatId: string;
  label: string;
  section: string;
  rowLabel: string;
  seatNumber: number;
  gridX: number;
  gridY: number;
  categoryId: string;
  priceMinor: number;
  currency: string;
  status: SeatStatus;
  mine: boolean;
  heldByOffer: boolean;
  heldUntil: string | null;
  accessible: boolean;
};

export type Category = {
  id: string;
  name: string;
  rank: number;
  priceMinor: number;
  currency: string;
  availableCount: number;
};

export type SeatMapData = {
  show: {
    id: string;
    title: string;
    kind: "MOVIE" | "CONCERT";
    description: string | null;
    posterHue: number;
    startsAt: string;
    doorsAt: string | null;
    status: string;
    organiser: { id: string; name: string };
    venue: { id: string; name: string; city: string; timezone: string };
    layout: { id: string; name: string };
  };
  categories: Category[];
  seats: Seat[];
  counts: { total: number; AVAILABLE: number; HELD: number; BOOKED: number };
  soldOut: boolean;
  version: string;
  ttlSeconds: number;
};
