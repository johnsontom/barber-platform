# Home-service booking handoff

## Twenty-minute setup after home arrival - 1 November 2026

New home bookings reserve a fixed 20-minute setup period after arrival, followed
by the full menu treatment duration. Arrival at 07:00 for a 90-minute treatment
means setup until 07:20 and treatment until 08:50. The treatment price and its
90-minute duration remain unchanged. Home availability covers arrival, setup
and treatment; travel still occurs outside those hours if necessary and the
full departure-to-return block, including buffers, prevents overlaps.

The quote and customer/owner booking details show setup and treatment start.
Return routing now uses completion after setup and treatment. Saved completion
and reservation timestamps preserve the setup interval, and displayed treatment
start is derived from saved completion minus the saved treatment duration.
Existing bookings retain their original timings; no database migration or
rewrite of old appointments is required. Pricing signatures include setup to
invalidate reviewed quotes from an older schedule. New home snapshots use
`distance-bands-setup20-v1` as their quote version.

Verification: all 142 automated tests passed, including the 07:00 arrival /
07:20 treatment start / 08:50 finish example, setup crossing midnight, overlap
reservations and preservation of older bookings. All three isolated MySQL
tests passed, including saved setup/completion timing and rota conflict checks.
JavaScript syntax and all Pug templates passed. These checks used simulated
routing and did not create project appointments or make live provider calls.

This update adds setup to the arrival-and-treatment availability semantics in
the previous update below.

## Home hours mean arrival and treatment - 1 November 2026

The home rota now covers arrival at the customer's home through treatment
completion. A 07:00 to 08:00 shift permits a 07:00 arrival and treatment lasting
until 08:00, even when the outbound journey requires departure at 06:00 and the
return finishes at 09:00. Travel and buffers can lie outside the home hours.
The editor labels its fields **Earliest arrival** and **Treatment finish by**,
and both the editor and customer booking page explain this behavior.

Full outbound, treatment, return and buffer reservations continue to prevent
overlaps across visit types and dates. The reservation must still begin in the
future. Home days off apply to treatment dates; a date touched only by travel
does not block the appointment. Rota edits protect the saved treatment duration
rather than the current menu duration. No migration or changes to saved rotas,
appointment snapshots or project records are needed for this correction.

Verification: all 141 automated tests passed, including a 07:00 arrival for
a full hour of treatment in a 07:00 to 08:00 home window, reservations outside
that window, and edits protecting saved treatment durations. The isolated
MySQL suite passed all three tests, including arrival-boundary booking and
rota updates plus cross-date concurrency. JavaScript syntax and all Pug
templates passed. Routing in these regression checks was simulated; no
project appointment was created and no live provider call was required.

This correction supersedes the full-journey home-rota requirement in the
independent home availability update below.

## Independent home availability update - 1 November 2026

Home bookings now use a separate barber rota and are independent of salon
opening hours. A 9am arrival with a one-hour outbound journey can depart at
8am, even when the salon opens at 9am. Until a home rota is saved, customers
can request arrivals throughout the day, subject to existing reservations and
home date overrides. Managers can configure home working hours and days off
under **Barber Availability > Visit type > Home visits**.

Outbound travel, treatment, return travel and buffers must fit any configured
home rota. All pending and confirmed appointments still block overlapping
reservations across both visit types. Trips crossing midnight check every
date touched, including adjacent-date bookings and home days off. The barber
row lock serializes conflicting requests even when their arrival dates differ.
Salon availability changes check salon bookings; home availability changes
check complete home reservation blocks.

The additive `008_home_availability.sql` migration creates
`barber_home_weekly_availability` and `barber_home_availability_dates`. It has
been applied to the configured project database; all eight existing appointments
were preserved, along with existing salon rotas, accounts and passwords.
Fresh database installs include the same tables in `database/schema.sql`.

Verification: all 136 automated tests passed; JavaScript syntax and every Pug
template passed. The isolated real-MySQL integration suite passed all three
tests, including migration repeatability, a 9am arrival with one hour of travel,
and cross-midnight booking concurrency. Running-app HTTP/authentication smoke
checks passed on `http://localhost:3000`. A read-only check against salon 6,
service 11 and barber 1 accepted the 20 November 2026 9am arrival with simulated
60-minute journey legs; no project appointment was created by these checks.
Live Google routing and browser interaction were not repeated for this update.

This update supersedes salon opening-hour and salon-rota restrictions on home
visits described in the historical records below. Current behavior and setup
instructions are also documented in the README.

## Automatic setup update — 31 October 2026

Home visits now use global defaults for every active salon, including future
salons. No per-salon ID or `originVerified` setting is required. Quotes geocode
the current saved salon street address and city through Google before routing;
approximate directory coordinates are not used. An address edit invalidates a
reviewed quote, and the address/status is locked during transactional revalidation.
The existing pricing, pending reservations, barber shifts and quote snapshots remain.

The project's `.env` was updated to enable automatic setup and remove obsolete
manual origin entries, preserving the Google key, email configuration and any
custom pricing. Use `npm.cmd run home:configure` to repeat that setup and
`npm.cmd run home:check` to check active salons' saved departure addresses.
Optional per-salon overrides remain available for prices, buffers and opt-outs.

The new MySQL integration test passed with a newly inserted salon quoting and
saving a pending home visit without per-salon configuration. Existing booking
and admin-report MySQL tests passed, including migration/record preservation,
barber availability races, snapshot constraints and all admin report sections.
The full automated suite passed all 88 tests, and JavaScript syntax/all Pug
template checks passed. No project salon or appointment rows were modified.

Live Google address checks reached the provider but remain blocked by the key's
IP allowlist: this local server sends requests over IPv6. The initial diagnostic
incorrectly reported website restrictions because Google's IP-denial message
mentions an "empty referer". The classifier now requires an explicit referer
restriction before reporting that category; IPv4/IPv6 regression tests cover
this distinction without exposing provider bodies or credentials. The project
loads its key from `.env` without an inherited-key override or duplicate entry.
Allow the server's current public outgoing IPv6 address in the key's application
restrictions and keep **Geocoding API** and **Routes API** allowed. Rerun
`home:check` after saving; restart the app if its `.env` key changes.
Google's address precision checks do not establish that a business occupies a
location: salon owners/admins remain responsible for entering the real departure
address, including the postcode. Unverifiable addresses cannot create home quotes.

This update supersedes the manual salon-origin setup in the original
28 October implementation record below. Current instructions are in the README.

Files updated for this automatic setup: `lib/home-service.js`,
`lib/appointments.js`, `lib/booking-quotes.js`, `lib/routing.js`,
`routes/appointments.js`, `lib/admin-salon-data.js`, `routes/admin-salons.js`,
`views/admin-salon-details.pug`, `views/edit-salon.pug`, `views/admin-salons.pug`,
`.env`, `.env.example`, `package.json`, `README.md`,
`scripts/preview-booking.js`, `scripts/check-booking.js`,
`scripts/configure-home-services.js`, `scripts/check-home-service-salons.js`,
`test/fixtures.js`, `test/automatic-home-service.test.js`,
`test/routing.test.js`, `test/mysql.integration.js`, and this handoff.

## Original implementation record — 28 October 2026

Implemented on 28 October 2026 in the existing Barber Finder project. The
additive migration has been applied to the configured project database. All six
existing appointments remain present. Home visits remain disabled until the
server routing credentials and independently verified salon origins are configured.

## Architecture found and extended

The app uses Express/Pug, MySQL 8.4, `mysql2/promise`, and MySQL-backed sessions.
`server.js` mounts `routes/appointments.js`; older duplicate booking routes in
the monolith are disabled. `lib/appointments.js` supplies local-wall-clock
parsing, opening hours, 30-minute slots, service/barber relationship validation,
and overlap checks. Customer sessions use booking tokens, and creation uses a
salon/day MySQL advisory lock and transaction. Approved salon owners manage the
existing pending/confirmed/cancelled/completed lifecycle.

Directory search has postcode/Nominatim lookups and straight-line distances.
Those estimates are unsuitable for booking quotes, so a replaceable server-side
Google Geocoding/Routes adapter was added. No existing directory integration was
removed. No dependencies were added or payment processing introduced.

The quote table is one-to-one with appointments. New salon and home bookings
save their service price, duration and complete schedule. Existing appointments
without a snapshot fall back to the previous service-price/duration behavior.
All affected active dashboard/report queries use saved totals when available.

## Scheduling and pricing

An arrival is verified on demand after the customer enters an address. The grid
labels home times **Check travel**, and the server offers a submission-ready
quote only after the complete travel block is available. This avoids routing
every candidate time and still uses appointment-time traffic estimates.

- Departure = arrival minus outbound duration.
- Completion = arrival plus service duration.
- Return to salon = completion plus separately routed return duration.
- Reserved block = departure minus departure buffer through return plus return buffer.

Google driving routes accept departure times. The adapter iterates the outbound
departure/duration until stable and rejects unstable estimates. It routes the
return at service completion, rounds journey durations up to whole minutes, and
checks the entire block against trading hours, the current time, and all pending
and confirmed bookings for that barber (including unassigned legacy bookings).
Home completion is blocked until the reserved journey ends. Cancellation or
decline releases the reservation and retains both booking and quote history.

Default example round-trip bands are ≤3 miles: £5, >3–6 miles: £8, >6–10 miles:
£12, and >10 miles: outside coverage. The fee compares unrounded metres using
1609.344 metres/mile. Buffers default to five minutes each. Configuration supports
per-salon enablement, verified origin, increasing band thresholds/fees, a maximum
round-trip distance, and integer departure/return buffers from 0 to 120 minutes.
The service price plus travel fee is the entire quoted total.

Quotes are bound to the customer session, address, selected service/barber and
arrival. They expire after ten minutes. Submission recalculates both routes and
the server total, requires review if pricing changes, and rechecks availability
under the lock. The transaction begins after lock acquisition, locks the service
row against price edits, and inserts the appointment and snapshot atomically.
A unique token hash prevents duplicates, including requests for different slots.
Client-provided price, distance, duration and reservation overrides are rejected.

## Database and environment

Run `npm.cmd run db:migrate` in Windows PowerShell to apply
`database/migrations/002_booking_quotes.sql`; it is safe to rerun. New databases
include the same table in `database/schema.sql`. No existing appointment is
updated, deleted, truncated or backfilled. Monetary values use `DECIMAL(10,2)`;
the table has a unique token key, a block index, foreign key, and quote-total,
distance, type and schedule checks.

Required environment/configuration:

| Setting | Purpose |
| --- | --- |
| Existing `DB_*` and `SESSION_SECRET` | Database/session access |
| `APP_TIME_ZONE` | Defaults to Europe/London; consistent local DATETIME parsing and explicit RFC3339 routing departures |
| `GOOGLE_MAPS_SERVER_KEY` | Server-only key for Google Geocoding API and Routes API |
| `HOME_SERVICE_ENABLED` | Global kill switch; only literal `true` enables home service |
| `HOME_SERVICE_SALONS_JSON` | Per-salon enabled flag, independently verified origin, bands, round-trip coverage and buffers |

The README and `.env.example` contain setup instructions. Google API/project
billing and quotas must be configured externally. Demo salon addresses and
approximate directory coordinates must not be marked verified. No paid API
calls were made during automated testing. Missing keys, invalid addresses,
unavailable routes, quota/provider errors, unstable traffic and out-of-area
journeys fail closed.

Customer coordinates are not persisted and provider responses are not cached
across checks or reused at submission. Operational quote/schedule metrics and
the required service address are saved. Only the booking customer, its salon
owner or an administrator can view home addresses; response caching is disabled.
Review provider terms for operational snapshot retention and set the application's
booking-data retention policy before production activation.

## Files changed by this implementation

The workspace already contained unrelated changes; these were preserved.

| File | Reason |
| --- | --- |
| `.env.example` | Routing, time zone, enablement and per-salon configuration settings |
| `package.json` | Test, syntax/template, schema, migration and isolated preview commands |
| `README.md` | Customer flow, migration, configuration, pricing, routing and verification instructions |
| `server.js` | Explicit booking time zone; saved totals/durations in affected appointment dashboard and report queries |
| `database/schema.sql` | Quote table for fresh installs |
| `database/migrations/002_booking_quotes.sql` | Additive quote table, indexes and constraints |
| `lib/appointments.js` | Shared full-block conflicts, snapshot durations, date horizon and DST-gap validation |
| `lib/home-service.js` | Central salon configuration, address validation, band pricing, schedule calculations and override rejection |
| `lib/routing.js` | Replaceable Google address/road-routing adapter and appointment-time traffic estimates |
| `lib/booking-quotes.js` | Quote preparation, browser-safe breakdown, pricing signatures and transactional snapshot insertion |
| `routes/appointments.js` | Quote endpoint, home submission, transaction/token protections, snapshot queries and lifecycle enforcement |
| `views/booking.pug` | Salon/home choice, address, arrival check, full quote and accessible status feedback |
| `views/appointments.pug` | Visit type and saved home price breakdown |
| `views/appointment-confirmation.pug` | Home address, journeys, saved prices and home-specific confirmation wording |
| `views/manage-appointments.pug` | Owner home details, schedule, quote and decline action |
| `public/js/booking.js` | Quote loading/errors, selection invalidation, expiry and duplicate-submit feedback |
| `public/css/booking.css` | Scoped dark premium appointment styling and responsive quote breakdown |
| `scripts/check-booking.js` | JavaScript syntax and all-Pug compilation checks |
| `scripts/inspect-booking-schema.js` | Read-only inspection of the actual booking-related MySQL columns |
| `scripts/migrate-booking.js` | Additive migration application and existing appointment-count check |
| `scripts/sync-booking-schema.js` | Maintainer utility to sync the fresh schema with the migration |
| `scripts/preview-booking.js` | Isolated synthetic UI preview without real bookings or paid API calls |
| `scripts/smoke-booking.js` | Read-only running-app HTTP/authentication smoke checks |
| `test/fixtures.js` | Synthetic SQL/transaction/lock/session/routing fixtures |
| `test/home-service.test.js` | Exact pricing boundaries, configuration, scheduling, legacy conflicts and local dates |
| `test/routing.test.js` | Independent legs, traffic convergence, address precision and provider failure handling |
| `test/booking-router.test.js` | Salon regression, quote binding, tampering, expiry, concurrency, duplicates, rollback, privacy and cancellation |
| `test/templates.test.js` | Home quote content, address-free salon flow and escaped confirmation rendering |
| `test/mysql.integration.js` | Isolated real MySQL migration, lock, constraint, snapshot and legacy regression verification |
| `docs/home-service-handoff.md` | Architecture, changed files, actual verification results and remaining activation work |

## Actual verification

| Check | Result |
| --- | --- |
| `npm.cmd test` | 24 passed, zero failed/skipped; mocked routing and transaction/concurrency fixtures plus Pug rendering |
| `npm.cmd run test:mysql` | Passed against MySQL 8.4 in a randomly named temporary database; real concurrent home requests accepted only one, salon requests could not consume travel time, constraints rejected invalid snapshots, and legacy records survived migration |
| `npm.cmd run check` | JavaScript syntax and every Pug template passed |
| `npm.cmd run db:migrate` | Applied to the configured project database; existing appointment count remained six |
| App startup on port 3012 | Started successfully after migration |
| `node scripts/smoke-booking.js http://127.0.0.1:3012` | `/` and `/login`: 200; `/booking` and `/appointments`: 302 to login without authentication |
| Desktop/mobile visual QA | Unverified: computer-use stopped because it could not confidently determine Chrome's current URL |
| Live Google routing/traffic check | Not run; no configured provider credentials or verified production salon origin were supplied |

The test database is removed by its suite; project records are never imported
into it. The isolated preview and smoke-test app processes are stopped after
verification. No production home visit was created.

## Remaining activation work

Configure a Google server key and real verified salon origins; choose each
salon's bands/coverage/buffers; enable home visits; and restart the normal app.
Complete a live provider check and desktop/mobile visual review, including
address entry, loading/errors, successful quote, request confirmation and owner
decline. A full owner settings UI is deferred in favour of the authorised central
per-salon environment configuration. Online payment and manual out-of-area
approval remain outside this phase.
