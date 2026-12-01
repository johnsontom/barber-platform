# Booking fees, refunds and Barber Finder ChatGuard

## Architecture review and stages

The application remains Node/Express/MySQL/Pug. The active workflow is in `routes/appointments.js`; disabled duplicate routes in `server.js` remain untouched. A transaction, salon/day advisory lock, barber row lock and unique booking-token hash already protect booking creation. Immutable `appointment_quotes` contain service and home-travel prices and the full reserved journey. Home availability still means arrival through treatment completion, with 20 minutes of setup for new home visits.

No payment provider, fee ledger or refund workflow existed. Existing cancellations only changed appointment status. Messaging already uses `conversations` (one customer/salon pair) and `messages`, with customer/approved-owner authorization. The existing administrator dashboard uses `requireAdmin`; customers and owners cannot access its private records.

The implementation followed these stages:

1. Review existing routes, authentication, quotes, cancellations, messaging, admin screens and actual MySQL schema; report the plan before edits.
2. Add a separate fee ledger, official Stripe SDK adapter, hosted fee-only Checkout, signed webhooks, unpaid holds and a durable refund/notification worker.
3. Add local ChatGuard normalization/detection at the existing send endpoint, warnings, blocks, incident deduplication, review escalation, restrictions and challenges.
4. Reuse existing booking/theme components for checkout, payment/refund status and administrator fee/moderation screens.
5. Run existing tests plus rule, SDK-adapter and isolated MySQL/HTTP integration tests. Real Stripe Checkout remains a manual test until credentials are configured.

## Confirmed collection policy

- £2 fixed Barber Finder platform booking fee for salon and home appointments; configurable in the admin dashboard.
- Only the platform fee is charged online. Service and travel are paid to the salon separately.
- Fixed and percentage configurations are independent for salon and home bookings. Percentage uses service + travel, excludes the fee itself, and rounds to integer pence. Non-zero fees below Stripe's £0.30 GBP minimum are rejected rather than sent to Stripe.
- Settings start **disabled**. Live mode is off. No deployment or real charge was performed.
- A paid fee sends an appointment request to the salon; the salon still confirms availability.

## Local setup (PowerShell)

From the project directory:

```powershell
cd C:\Users\user\Documents\GitHub\barber-platform
npm.cmd install
docker compose up -d mysql
npm.cmd run db:migrate
npm.cmd test
npm.cmd run check
npm.cmd run test:mysql
npm.cmd run test:platform:mysql
```

The database must match your existing `.env` configuration. The migration is additive and repeatable, and checks that appointment counts and account/password values are preserved. Test suites create and drop only randomly named isolated test databases; they do not change project appointments or contact real payment/AI/email services.

Add these values directly to your **local** `.env`; do not paste them into chat or commit the file:

```dotenv
APP_BASE_URL=http://localhost:3000
STRIPE_MODE=test
STRIPE_SECRET_KEY=your_Stripe_test_secret_key
STRIPE_WEBHOOK_SECRET=your_local_Stripe_listener_signing_secret
STRIPE_LIVE_COLLECTION_ENABLED=false
CHATGUARD_EVIDENCE_DAYS=90
CHATGUARD_METADATA_DAYS=365
```

Obtain the test secret key from your Stripe account's test environment/API keys. Install the [Stripe CLI](https://docs.stripe.com/stripe-cli) if necessary, authenticate it, then run this in a separate terminal:

```powershell
stripe login
stripe listen --forward-to localhost:3000/webhooks/stripe --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.expired,payment_intent.payment_failed,refund.created,refund.updated,refund.failed
```

Copy the listener's `whsec_...` value into `STRIPE_WEBHOOK_SECRET`. Restart the application after changing `.env`:

```powershell
npm.cmd run dev
```

Keep the Stripe listener running. Sign in through the existing admin login, open `/admin/payments`, and enable the £2 fixed setting separately for salon and home bookings. The server refuses enabling fees while Stripe configuration is missing. The hosted checkout does not need a publishable key or Stripe Connect because it collects only Barber Finder's own fee.

Use Stripe's test card `4242 4242 4242 4242`, a future expiry and a test CVC. Test a salon booking, a home booking, failed payment, abandonment and cancellation by each role. Check the Stripe test dashboard, application status and webhook delivery together. Do not use a real card for testing.

SMTP reuses existing account-email settings. If email is unavailable, customer notices still appear in payment details and `/chatguard/appeals`; configured SMTP delivery uses the durable job queue. Email is delivered at least once: a crash after SMTP accepts an email can result in a repeated notice, with a stable Message-ID. Payments and refunds remain idempotent.

## Database changes

Migration `009_platform_payments.sql` adds `awaiting_payment` to the existing appointment enum. It adds:

| Table | Purpose / relationship |
|---|---|
| `platform_fee_settings` | Salon/home configuration, version and updating administrator |
| `booking_payments` | One fee payment per appointment; customer FK; unique Checkout and PaymentIntent references; amount/status/expiry |
| `booking_refunds` | One logical fee refund per payment; unique provider refund reference; pending/succeeded/failed status |
| `booking_refund_attempts` | Provider history per refund attempt, including failed retries |
| `payment_webhook_events` | Unique processed Stripe event IDs; transactionally deduplicated |
| `platform_jobs` | Durable refund/notification jobs; unique keys, retries and renewable ownership leases |
| `admin_audit_logs` | Administrator actions, actor/entity/reason/timestamp |
| `platform_notifications` | Customer booking/refund notices and administrator warnings |

Migration `010_chatguard.sql` adds:

| Table | Purpose / relationship |
|---|---|
| `chat_moderation_logs` | Conversation/user FKs; retained evidence, categories, level, review/appeal state; unique request hash |
| `user_restrictions` | Customer/owner messaging or account restrictions, administrator/reason, expiry and revocation |
| `chat_message_requests` | Transactional unique send requests linked to existing messages; prevents duplicate delivery |

Foreign keys, uniqueness, checks and indexes protect amounts, associations and duplicate operations. Existing appointment quotes are unchanged. Payment-hold and job scheduling times use UTC; appointment wall-clock times retain the existing London handling. The normal diary and rota edits include active unpaid holds and ignore expired ones.

## Payment and refund behavior

A reviewed fee-setting signature is checked again under a database lock. Fee bookings are initially `awaiting_payment` and reserve a slot for 35 minutes. Stripe requires at least 30 minutes for Checkout expiry, so a new checkout must start within the first five minutes. An already-created open checkout can be resumed before expiry. Appointment/departure must be later than the payment hold. Unpaid requests can be cancelled or expire; owners cannot confirm/complete them.

Only retrieved Stripe records establish payment success. The server verifies amount, currency, customer/appointment/payment metadata, PaymentIntent success/received amount and test/live mode. Browser return parameters do not establish success. The exact raw webhook bytes are authenticated with the official SDK before JSON middleware. Duplicate signed events are harmless.

Customer, owner and administrator cancellation share one transaction. A completed appointment cannot be cancelled/refunded. A paid cancellation creates exactly one logical fee refund and durable jobs. Late payment after cancellation/expiry queues a refund and never resurrects the slot. Stable Stripe idempotency keys and a fee-only PaymentIntent prevent duplicate or salon-payment refunds.

The worker runs every minute while the app is running. Jobs use MySQL `SKIP LOCKED`, leases, exponential backoff and crash recovery. Eight unsuccessful attempts require administrator attention; `/admin/payments` shows failed jobs/refunds. Retrying a provider-terminal failure creates a new recorded attempt; transient failures retain the original key. Pending provider refunds reconcile automatically. Bank processing takes additional time after Stripe processes a refund.

For live collection later, obtain explicit approval first. Configure production HTTPS, real Stripe credentials, a production signed webhook endpoint and `STRIPE_MODE=live` plus `STRIPE_LIVE_COLLECTION_ENABLED=true`. Configure the same webhook events in Stripe. These steps were **not performed**.

## ChatGuard, access and privacy

`lib/chat-moderation.js` uses local Unicode normalization, removal of invisible formatting, digit words/repetitions, phone/email/social patterns and off-platform intent rules. No external AI provider is used. Allowed examples include styles, availability, changes, opening times, duration, price discussions and paying service/travel separately to the salon. Detection is heuristic; unfamiliar wording can evade rules and ambiguous language can be flagged.

Warnings preserve the message for editing and allow explicit acknowledgment of a legitimate discussion. Clear blocks cannot be bypassed by acknowledgment. Three blocked incidents in 90 days, or explicit fee bypass, escalate to administrator review. Dismissed false positives are excluded from counts. There is no automatic permanent ban.

`/admin/chatguard` shows involved accounts, salons, categories, timestamps, repeated violations and appeals. Incident detail shows retained flagged evidence, recent conversation context and administrator action history. Administrators can review, dismiss, warn, restrict messaging, restore messaging, temporarily suspend an account or restore account access. Restrictions are bounded to 1–720 hours and require a reason; administrative evidence access and actions are audited. Customer/owner APIs never expose administrator moderation evidence or another account's incidents.

Users see transparency at `/privacy/chatguard` and can challenge their own incidents at `/chatguard/appeals`, including during suspension. Automatic cleanup removes flagged text after the configurable evidence period (90 days by default), resolved metadata after 365 days, and old send-request keys. Open reviews retain metadata until resolved; text still expires. Ordinary chat history retains the application's existing behavior.

Before production, the platform operator must finalize its UK privacy notice, lawful basis for anti-circumvention moderation, contact/data-rights process, standard-chat and audit/financial retention, and Stripe/SMTP processor arrangements. The application provides transparency, restricted access and a human challenge route; it does not substitute for those business/legal decisions.

## Tests and verification limits

### Offline booking follow-up

The original rules missed requests such as `book offline` and the reported typo `book offliune`. These now trigger the server-side `off_platform_booking` block, including `off line`, `off-line`, and requests to arrange or schedule an offline appointment. Being offline and declining an offline booking remain allowed. Regression tests verify customer and salon sends, attempted warning overrides, incident recording, and that rejected messages never enter the delivered message table.

Files modified for this fix: `lib/chat-moderation.js`, `test/chatguard.test.js`, `test/platform.integration.js`, and this document. No database migration is required. Reload the chat after the Node server has reloaded; if using `npm.cmd start`, restart that process to load the changed service. `npm.cmd run dev` uses nodemon and reloads changed JavaScript automatically.

Follow-up verification: 191 unit tests, 15 platform MySQL integration tests, and JavaScript/Pug checks passed. The other MySQL suites were unchanged by this detection fix.

Verified locally: 189 unit tests, 39 tests across the six MySQL integration suites, and all JavaScript/Pug syntax checks passed. The real server started against the migrated local database; homepage, existing admin login and chat privacy returned successfully, while booking, messaging and new administrator pages kept their login gates. Existing accounts/passwords and all 8 project appointments were preserved. Salon/home fee settings remain disabled at £2, with Stripe test mode unconfigured.

`npm.cmd test` includes all existing tests plus ChatGuard examples/false positives, integer fee arithmetic, Stripe adapter requests and official SDK signature rejection. `npm.cmd run test:platform:mysql` tests actual HTTP routes and MySQL transactions with a simulated Stripe API: salon/home holds and fees, payment success/failure/abandonment, duplicate checkout/event/refund prevention, all cancellation roles, late/concurrent settlement and cancellation, pending/failed/refunded states, retries and lease recovery, role/CSRF/rate checks, customer/owner messaging, warnings/blocks/deduplication, admin review/actions/restrictions, private appeals and evidence cleanup.

Real Stripe Checkout/webhook/refund behavior and email deliverability must still be verified with your own test credentials. Live charging and deployment remain disabled.

For read-only visual fixtures without credentials or a database, run `node scripts/preview-platform.js` and open `http://127.0.0.1:3402` or `http://127.0.0.1:3402/admin/payments`. These previews do not process forms. Check desktop/mobile widths and both theme settings in your browser; automated browser preview access was unavailable in this workspace.

## Files created for this feature

```text
database/migrations/009_platform_payments.sql
database/migrations/010_chatguard.sql
lib/platform-fees.js
lib/stripe-payment-provider.js
lib/platform-security.js
lib/booking-payments.js
lib/platform-worker.js
lib/chat-moderation.js
routes/platform-payments.js
routes/platform-admin.js
views/platform-layout.pug
views/booking-payment.pug
views/mixins/booking-payment-status.pug
views/admin-payments.pug
views/admin-chatguard.pug
views/admin-chatguard-incident.pug
views/chatguard-appeals.pug
views/chatguard-privacy.pug
public/css/platform.css
test/platform-fees.test.js
test/chatguard.test.js
test/platform.integration.js
scripts/preview-platform.js
docs/platform-fees-chatguard.md
```

## Existing files modified for this feature

```text
.env.example
README.md
package.json
package-lock.json
database/schema.sql
server.js
routes/appointments.js
routes/messages.js
routes/barber-availability.js
public/js/booking.js
views/booking.pug
views/appointment-confirmation.pug
views/appointments.pug
views/manage-appointments.pug
views/dashboard.pug
views/messages.pug
views/salon-details.pug
scripts/migrate-booking.js
scripts/check-booking.js
test/fixtures.js
test/mysql.integration.js
test/templates.test.js
```

Other pre-existing working-tree changes are preserved.
