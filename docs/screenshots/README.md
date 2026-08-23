# Screenshots

Generated from the running app, not committed (the build sandbox can't launch a browser).

```bash
npm run dev                       # start the app
npx playwright install chromium   # one-time, if not already installed
npm run screenshots               # writes browse.png, seat-map.png, ticket-stub.png here
```

`npm run screenshots` runs [`scripts/screenshots.ts`](../../scripts/screenshots.ts): it signs in as
the customer demo account, selects seats, and captures the browse grid, the dark-auditorium seat map
(with a live selection + checkout), and the perforated ticket stub with its QR.
