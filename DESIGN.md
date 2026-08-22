# DESIGN.md — Box Office

Design direction, written before any component. The rule for every decision: it must fall out of
**this** brief (a ticket platform whose product is the seat map), not out of a generic "SaaS app"
prompt. Where a choice could belong to any dashboard, it is changed.

## Concept: two rooms

A theatre has a **front of house** and a **house**. The product mirrors that literally, and the
contrast between the two surfaces is most of the perceived quality:

- **Front of house** — browsing, account, checkout chrome. A light, warm, editorial surface: ticket
  stock and printed programmes. Strong type, generous space, stamped-ink accents.
- **The house** — the seat map. A **dark auditorium surface**, because you are looking into a
  darkened room where the stage/screen is the light source. This is a *reasoned* dark, not a default.

## Forbidden (the default AI aesthetic)

No near-black + single acid accent; no violet/indigo (`#6366F1` & neighbours); no glassmorphism; no
gradient-filled headlines; no floating blurred orbs; no scroll-triggered fade-ups; no emoji as
icons; no "✨". If a screen starts to look like a generic AI SaaS landing page, it is wrong.

## Colour tokens (6 named)

Warm, printed, theatrical — nothing cool or neon.

| Token        | Hex        | Role |
|--------------|------------|------|
| `--paper`    | `#F4EEE1`  | Front-of-house ground — warm ticket stock. |
| `--ink`      | `#1C1917`  | Primary text; warm near-black (never pure `#000`). |
| `--marquee`  | `#B3122B`  | Primary accent — stamped theatrical red (CTAs, live countdown, selection ring). |
| `--gild`     | `#B0842F`  | Secondary accent — brass/gilt lettering; your-selection fill. |
| `--house`    | `#141110`  | The auditorium surface — deep warm charcoal. |
| `--stage`    | `#E9B84C`  | Stage-light glow — the screen marker + focus glow on the dark map. |

Supporting neutrals derived from these: `--paper-2` (raised cards), `--house-2` (map panels),
`--line` (hairlines), `--muted` (secondary text). Full light/dark token sets live in
`src/app/globals.css`; the dark map defines its own on-surface neutrals for WCAG AA contrast.

**Contrast check (AA):** ink on paper ≈ 13:1; paper-white text on `--house` ≈ 15:1; `--marquee` on
paper ≈ 5.2:1 (AA for ≥16px and UI). Seat state is never colour-alone (see below).

## Type

- **Display — Fraunces** (variable old-style serif). Playbill/programme voice for titles and the
  marquee. Optical sizing + high contrast reads as *printed*, not as a UI font.
- **Body — Inter.** Neutral, legible UI and prose. It carries information; the serif carries voice.
- **Mono — IBM Plex Mono.** Seat labels (`D7`), prices (`₹450`), booking refs (`BX-7F3K9Q2`). This
  is the ticket-stock / departure-board register and it earns its place on every stub and seat.

Type scale (1.250, major third): 12 · 14 · 16 · 20 · 25 · 31 · 39 · 49px. Display uses the top of
the scale; body sits at 16/14; mono at 13–14 with tracking.

## Spacing & radius

4px base scale: 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64. Radii are small and stock-like: 6px controls,
10px cards, and the stub's perforation curve. Nothing pill-shaped or blobby.

## Signature element — the seat map

The product. Built with architectural fidelity, not a 10×10 grid:

- A **curved stage/screen marker** at the top with the sightline implied; **aisles are real gaps**
  (from seat `gridX`), **row letters in the margins**, section labels, uneven rows.
- **Seat state by shape + fill + label, never colour alone:**
  - *available* — hollow outline
  - *your selection* — filled `--gild`, `--marquee` ring
  - *held by someone else* — hatched fill
  - *booked* — solid, dimmed
  - *your booking* — marked with your initials
- Hover → tooltip with category + price, anchored to the seat.
- **Countdown lives on the map** — a ring around the selection plus a persistent bar; under 60s it
  changes label *and* colour.
- Zoom/pan on large venues; **keyboard arrows** move seat-to-seat; the focused seat is announced:
  "Row D, seat 7, Premium, ₹450, available."
- **Live SSE flips** animate: when someone takes a seat you were eyeing, it flips with a small
  legible motion. Real-time only feels real if you can see it happen.

## Ticket stub (the confirmation)

An actual stub: a **perforated tear-off** (repeating radial-gradient mask, not an image), the QR on
the tear-off, monospace booking ref, seat + showtime set large. This is the README screenshot.

## Motion budget

Springs (`stiffness: 380, damping: 32`), nothing over 400ms, only `transform`/`opacity`. Animate
exactly: seat selection, the countdown ring, live seat flips from SSE, the 409 rollback (one lateral
shake on the lost seats), and the stub sliding into place. Nothing else moves.
`prefers-reduced-motion` removes all of it.

## Quality floor

WCAG AA (verified on the dark map); full keyboard path through selection and checkout; 375px works
and the map scrolls with snap; every state designed — loading (skeleton map), empty (no shows),
error, hold-expired, seats-taken, offer-expired, sold-out-with-waitlist.

---

## Self-critique — would this fall out of a generic "ticket app" prompt?

- **Two surfaces (light FOH + dark house).** A generic prompt would make everything one theme
  (probably all-dark, the default). Splitting them, and justifying the dark as *the darkened house*,
  is specific to this brief. **Kept.**
- **Palette.** First instinct was a safe indigo/slate — that is the forbidden default. Swapped for
  warm ticket-stock paper + stamped red + gilt + a stage-light amber. **Changed.**
- **Mono for seat/price/ref.** A generic app would set prices in the body font. Using a
  departure-board mono for the ticket register is a box-office decision. **Kept.**
- **Seat state by shape+fill+label, not colour.** The lazy version is five colours; that fails
  colour-blind users and looks like a heatmap. Encoding shape+fill+label is both accessible and more
  "printed ticket". **Kept.**
- **Countdown on the map as a ring.** Generic version is a banner timer. Putting it around the
  selection ties time pressure to the thing being lost. **Kept.**
- **Perforated stub via radial-gradient mask.** A generic app shows a confirmation card. The stub is
  the memorable artefact. **Kept.**
