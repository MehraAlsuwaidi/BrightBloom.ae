# BrightBloom

Website and order system for custom 9:16 videos and images.

## Try it

Needs Node 22. Locally it needs no accounts: data and files are kept in the `data` folder.

```bash
npm install
```

```bash
ADMIN_PHONES=+971500000001 npm run demo
```

Open http://localhost:3000. In demo mode Google sign-in
accepts any email and payments are simulated. Create an account with `050 000 0001` to see the admin view.
Demo mode lets anyone sign in as anyone, so never use it on a public address.

## Deploy on Vercel

The repository already tells Vercel how to build (`vercel.json`), so leave the build settings alone.
Vercel's free Hobby plan is for non-commercial use only, so a shop needs the Pro plan.

In your Vercel project:

1. **Storage → Turso Cloud** (database): create one and connect it to the project.
   It adds `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.
2. **Storage → Blob**: create a **public** store (portfolio and previews) and connect it.
   It adds `BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID`.
3. **Storage → Blob**: create a second, **private** store (paid downloads and customer photos).
   When connecting it, set the variable prefix to `PRIVATE_BLOB`, so the names are
   `PRIVATE_BLOB_READ_WRITE_TOKEN` or `PRIVATE_BLOB_STORE_ID`.
4. **Settings → Environment Variables**: add `ADMIN_EMAILS`, the Google and Ziina values
   from `.env.example`, and keep `ZIINA_TEST_MODE=true` for now.
5. **Deployments → Redeploy**, so the new variables are picked up.

Customers can sign up with a mobile number and password straight away. No SMS or email service is
needed, so a number is not verified, and a forgotten password is replaced in **Admin → Accounts**. The admin view needs Google:
sign in with an address listed in `ADMIN_EMAILS`.

## After the first deploy

1. In Google Cloud, add your site address to the OAuth client's **Authorised JavaScript origins**.
2. If you use your own domain, set `PUBLIC_URL` to it.
3. In the admin view, under **Settings**, you can change the WhatsApp number (the starting one is +971 52 771 9930).
4. Replace the sample portfolio pieces and products with your own.
   Ready-made products need a download file, or you deliver each order by hand.
5. Optional: register `https://YOUR-SITE/api/ziina/webhook` as a webhook in Ziina.
6. Upload one video, place one Ziina test payment and check the order shows as paid.
   Then set `ZIINA_TEST_MODE=false`.

## Other hosting

`render.yaml` deploys to Render with a persistent disk (**New → Blueprint**). On any server with a
disk, run `npm start` with `NODE_ENV=production` and `PUBLIC_URL` set, behind HTTPS. There the
database and files are kept in `DATA_DIR`: back it up.

## How orders work

Each order has three separate states:

- **Approval:** pending, revision required, on hold, approved or declined.
- **Production:** not started through to completed, or cancelled. Work starts only once the order is confirmed.
- **Payment:** worked out from the money received.

An approved order is confirmed when the upfront payment arrives: 50%, or 100% for express delivery. If staff change a
quotation before it is paid, the customer has to accept the new version first. Ready-made designs skip approval and are
paid in full when bought.

Customers accept the payment terms before each payment, and that acceptance is recorded. If you change the wording
in `public/js/pricing.js`, change `TERMS_VERSION` too. Refunds are sent in Ziina; record them on the order so the
figures and the download lock stay right. Add your refund and cancellation policy under **Admin → Settings**.

**Admin → Packages & Pricing** changes prices, discounts and what each package includes, and keeps a history.
Orders already placed keep their prices. **Admin → Products**: only published designs are on the site. A design that
has orders can be archived, not deleted.

**Making an order.** Assign it to a designer (a team member with the Designer role sees only their own orders).
Upload a preview for the customer to approve; pictures are watermarked, videos are not. Upload the finished file,
mark the design completed, then **Release** it. The customer can download once it is released and paid in full.
Closed dates are set under **Admin → Settings**.

**Designs and figures.** **Recent Work** (home page), **Customized Designs** and **Pre-made Designs** are managed
separately; only pre-made designs have prices. **Analytics** shows revenue, products, customers and studio figures
for any dates, with CSV export.

**Customers and team.** **Admin → Customers** lists customers with their orders, notes and messages.
**Accounts & Permissions** adds team members with a temporary password. The team is reminded of close and late
deliveries inside the app; customers can switch off announcements but not updates about their own orders.

A download unlocks only when the order is paid. For cash or bank transfer, use **Mark AED … as received**. Staff roles are set under **Admin → Accounts & Permissions**; addresses in `ADMIN_EMAILS` are always Super Admin.
Ready-made designs skip approval.

A person who signs in with Gmail and later with their phone gets two separate accounts.

## Tests

```bash
npm test
```
