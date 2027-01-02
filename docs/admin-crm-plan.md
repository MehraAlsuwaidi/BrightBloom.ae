# BrightBloom admin CRM: implementation plan

## What exists and is kept

| Area | Kept as it is |
|---|---|
| Stack | Node 22 and Express 5, vanilla JavaScript app, Turso (libSQL), Vercel Blob, Ziina, Google sign-in |
| Data | All accounts, orders, products, portfolio items, FAQs, payments and settings |
| Rules | Prices in `public/js/pricing.js`, 14 to 60 day delivery window, express surcharge, 50% or 100% upfront, downloads locked until paid, server-side checks |
| Admin features | Order status and messages, finished-file upload, recording outside payments, content editing, accounts, prices, broadcast notification |

## Database changes (all additive; nothing is dropped or rewritten)

| Phase | Change |
|---|---|
| 1 | `transactions` ledger (filled once from orders already paid), `audit_log`, `users.staff_role` |
| 2 | `orders.approval_status`, `orders.production_status` (filled from today's `status`), `order_events`, quotation snapshots and versions |
| 3 | Terms acknowledgement (version and time), transaction type and gateway state, refunds |
| 4 | Product category, type, state and promotional price; editable packages; price history |
| 5 | Designer assignment, deadlines, previews, revision requests, file release, download log, unavailable dates |
| 6 | Customer notes, notification preferences |

## Phases

1. **Foundation**: full-screen admin layout, sidebar, search, notification centre, overview with real figures and date filters, staff roles enforced on the server, activity log.
2. **Orders and approvals**: order table and detail page, approval queue, separate approval, payment and production statuses, history.
3. **Payments**: approved quotations, terms acknowledgement, transactions module, refunds, payment reports.
4. **Catalogue**: product catalogue, packages and pricing, pricing snapshots, portfolio and FAQ upgrades.
5. **Production and delivery**: production board, designer role, delivery calendar, previews, released downloads.
6. **Customers**: customer directory and profiles, notification preferences.
7. **Analytics**: revenue, product, customer and operational reports with CSV export.

## Payment integration

Ziina stays the only gateway. A payment counts only after the server asks Ziina and checks the amount and currency; each payment is counted once. Refunds (Phase 3) depend on what Ziina's refund API allows for the account.

## Limits to decide on

- There is no email or SMS service, so notifications stay inside the site, and team members are added by giving a role to an account they have already created.
- No VAT or other tax is calculated today. Say if it should be.
- Refund and cancellation wording needs to be approved by BrightBloom before it is shown to customers.
