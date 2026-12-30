# BrightBloom

Website and order system for custom 9:16 videos and images.

## Try it

Needs Node 22.13 or newer.

```bash
npm install
```

```bash
ADMIN_PHONES=+971500000001 npm run demo
```

Open http://localhost:3000. In demo mode the SMS code is shown on screen, Google sign-in
accepts any email and payments are simulated. Sign in with `050 000 0001` to see the admin view.
Demo mode lets anyone sign in as anyone, so never use it on a public address.

## Go live

1. Copy `.env.example` to `.env` and fill it in.
2. Run `npm start`, with `NODE_ENV=production` and `PUBLIC_URL` set, behind HTTPS.
3. Host it somewhere with a **persistent disk** (a VPS, or a Render or Railway service with a volume).
   Static-only hosting will not work. Everything is kept in `DATA_DIR`: back it up.
4. In the admin view, under **Settings**, enter your real WhatsApp number.
5. Replace the sample slides, portfolio pieces and products with your own.
   Ready-made products need a download file, or you deliver each order by hand.
6. Optional: register `https://YOUR-SITE/api/ziina/webhook` as a webhook in Ziina.
7. Place one Ziina test payment and check the order shows as paid. Then set `ZIINA_TEST_MODE=false`.

## How orders work

`Pending approval` → `Approved` (customer can pay) → `Completed`, or `On hold` at any point.
A download unlocks only when the order is paid. For cash or bank transfer, use **Mark as paid**.
Ready-made designs skip approval.

A person who signs in with Gmail and later with their phone gets two separate accounts.

## Tests

```bash
npm test
```
