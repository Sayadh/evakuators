# API reference

Base: `https://api.evakuators.am/api/v1` (prod) or `http://localhost:4002/api/v1`
(dev). Every route is under the global `/api/v1` prefix (`main.ts`).

Throttle column shows overrides from the global default (60 req/60s per IP,
`app.module.ts`). "—" means the global default applies. Requests originating
from the server itself (Nuxt SSR over loopback) skip throttling entirely — see
`docs/auth-and-security.md` § "SSR is exempt".

## Public

| Method | Path | Throttle | Notes |
| --- | --- | --- | --- |
| `GET` | `/health` | — | `{ status, database: 'up'|'down', timestamp }` — checks DB with `SELECT 1` |
| `GET` | `/tow-trucks` | — | Returns the **card shape**, not full profiles — see "List vs detail" below. Query: `city`, `district`, `region` (+`regionCities`), `yerevan`, `limit` (default & max 200), `offset` |
| `GET` | `/tow-trucks/coverage` | — | One tiny record per active truck (`location`, `serviceAreas` slugs, `works24Hours`) — the input for every region/city/district `towTruckCount`. No contact details at all. See "List vs detail" |
| `GET` | `/tow-trucks/:slug` | — | The **only** endpoint that returns a full profile. 404 if not found or `isActive: false` |
| `GET` | `/tow-trucks/:slug/inactive-placement` | — | `{ placement }`: `regionSlug`, `citySlug`, `districtSlug` and `vehicleType` of a **deactivated** truck, `null` for an active or unknown slug. No contact details. Used for the profile page's 302 |
| `GET` | `/tow-trucks/:towTruckId/reviews` | — | Approved reviews only |
| `POST` | `/tow-trucks/:towTruckId/reviews` | 5/60s | Creates with `isApproved: false` — needs admin approval to appear |
| `GET` | `/reviews/latest?limit=` | — | Homepage strip (`LatestReviewsSection.vue`). Newest approved reviews with `rating >= 4` of **active** drivers, site-wide, each with `towTruck: { slug, driverName }` for the profile link. `limit` default 3, capped at 6. The 4★ floor is a showcase choice, not a filter on the record: every review, low ones included, stays on the driver's profile |
| `POST` | `/images` | 10/60s | Multipart, field name `file`, 30MB max (`MAX_UPLOAD_BYTES`, kept in sync by hand with the same-named constant in `image-processor.service.ts`) → returns `{ id, url, width, height }`, unattached until a registration references its id. Format is validated from the file's own bytes (`sharp().metadata().format`), not the client-declared mimetype: JPEG/PNG/WebP always, HEIC only if this sharp build has libheif — otherwise it returns a message telling the driver how to change the iPhone setting |
| `POST` | `/analytics/site-events` | 60/60s | Body `{ eventType: SITE_VISIT\|FREE_ROUTES_VIEW, visitorId }`. `202` + empty body, deduplicated to once per visitor per Armenia day — see `docs/analytics.md` § "Site-wide traffic" |
| `POST` | `/nearest-tow-trucks` | 10/60s per IP | Body `{ latitude, longitude, skipRouting? }` — the visitor's own position. Returns `{ results, routed }`, at most 10 drivers, each an ordinary **card shape** plus `straightLineMeters` and (when routing succeeded) `roadMeters`/`durationSeconds`. A **POST** despite being a read: a query string would put the visitor's exact coordinates in nginx's `access.log` next to their IP. The position is never stored. `skipRouting: true` asks for straight-line distances only — sent by the frontend once a visitor has spent their 2 detailed searches for the day, after which the search keeps working, unlimited and free. It is the one client-set flag the backend trusts uncorroborated, because it can only ask for **less**; the inverse ("route this one anyway") must never be added. A separate **global** daily budget (500 ORS calls/day, minus a safety margin — `ROUTE_ORS_DAILY_QUOTA`) is charged only when a search actually calls the route matrix (a 5-minute cache hit is free); once it is spent for the day, the search silently falls back to `routed: false` straight-line distances instead of erroring — there is no 429 for this, and it is never per-IP. **Unrelated to the visitor-facing "2 searches per day"**, which is per browser — see `docs/nearest-search.md` § "How often one person may search" |
| `POST` | `/registrations` | 5/60s | Driver registration submission — `imageIds` must reference images uploaded via `/images` and not already attached elsewhere. `latitude`/`longitude` are **optional** (the form's hardest step, and editable from the dashboard once approved — see `docs/data-model.md`), but must be sent **both or neither**: one alone is a 400. Also requires `privacyConsentAccepted: true` and a `privacyPolicyVersion` matching the server's current one — the version is checked *first*, before any other validation, so a tab left open across a policy change is told to reload rather than burning its 5/60s budget. The request and its consent record are written in **one transaction**: a stored registration with no consent is impossible. See `docs/auth-and-security.md` § "Privacy consent" |
| `GET` | `/free-routes` | — | `ACTIVE` only |
| `POST` | `/admin-auth/login` | 5/60s | `{ email, password }` → `{ token }`, or `{ requiresCode: true }` if the admin has linked Telegram 2FA (see below) |
| `POST` | `/admin-auth/verify-code` | 10/60s | Second step when `requiresCode: true` — `{ email, code }` → `{ token }`, 24h TTL |
| `POST` | `/driver-auth/login` | 10/60s | `{ phone, password }` → `{ token, towTruckId, slug, mustChangePassword }`, 30-day TTL. Unknown phone, no password set, and wrong password all return the **same** 401 message — the phone is public, so distinguishing them would report which numbers are accounts. No per-account lockout, for the same reason. `mustChangePassword` is true while the password is still the generated one; the dashboard blocks on it |
| `POST` | `/analytics/events` | 60/60s | Records one visitor interaction with a tow truck profile. Body `{ towTruckId, eventType, visitorId }` — `visitorId` must be a UUID v4 (browser-generated, see `frontend/utils/visitorId.ts`). Always `202` with an **empty body**, whether the event counted, was a same-day duplicate, or hit a deactivated truck (deliberately blind — see `docs/analytics.md` § Security); only an unknown `towTruckId` is a 404. The once-per-visitor-per-Armenia-calendar-day rule is enforced by a DB unique constraint, so extra requests can't inflate a number |
| `POST` | `/telegram/webhook` | — | Internal — driver bot. Telegram calls this, validated via `X-Telegram-Bot-Api-Secret-Token` header (`timingSafeEqual` against `TELEGRAM_WEBHOOK_SECRET`), not meant to be called directly |
| `POST` | `/admin-telegram/webhook` | — | Internal — separate admin 2FA/notification bot, same validation pattern against `ADMIN_TELEGRAM_WEBHOOK_SECRET`. See `docs/auth-and-security.md` |

## Driver-authenticated (`Authorization: Bearer <driver JWT>`, `DriverJwtGuard`)

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/my/tow-truck` | Own profile; throws if `isActive: false` even with a valid token |
| `PATCH` | `/my/tow-truck` | Body: `UpdateMyTowTruckDto`. **Does not write.** Queues a diff for moderation and answers with the queue status (`DriverProfileChangeStatusApi`), not a profile — see § "Driver edits are moderated". `pending: null` means nothing differed, which is normal: the dashboard submits every field whether or not it was touched |
| `PATCH` | `/my/tow-truck/password` | Body `{ currentPassword, newPassword }` (min 8, max 72 — bcrypt truncates past that). 10/60s, stricter than the global default because the request itself is a guess at `currentPassword`. Answers **204** with no body, and a wrong current password answers **400, not 401**: `apiFetch` logs the driver out on any 401 from a `/my/*` path, so a 401 here would eject them for a typo. Clears `mustChangePassword`. Does not invalidate any session, including the caller's |
| `PATCH` | `/my/tow-truck/coordinates` | Body: `SetCoordinatesDto`. Also queues — a base location is as public a claim as a service area, and leaving it self-service would make it the way around the review. Same response shape |
| `GET` | `/my/tow-truck/profile-change` | What is queued for this driver, or why the last attempt was refused. Never both |
| `DELETE` | `/my/tow-truck/profile-change` | Withdraws the queued edit. Nothing was applied, so it is deleted rather than marked cancelled |
| `GET` | `/my/tow-truck/privacy-consent` | `{ requiresPrivacyConsent, policyVersion, acceptedAt }`. The **authoritative** answer — `DriverSession.requiresPrivacyConsent` from login is a cached copy that goes stale across a version bump or a consent given in another tab, so the dashboard re-reads this on load |
| `POST` | `/my/tow-truck/privacy-consent` | Body `{ policyVersion, accepted: true }`. **Idempotent**: a second call returns the *first* acceptance's `acceptedAt` rather than writing a second row, so a double-tapped button is one consent. A `policyVersion` other than the server's current one is **400** ("reload the page"), never a silent upgrade. `accepted: false` is rejected by `@Equals(true)`. There is deliberately **no `consentTextHash` field** — the server hashes its own canonical text; see `docs/auth-and-security.md` § "Privacy consent". 10/60s. Answers 200 with the new status, not 204, because the response is what clears the frontend's block |
| `DELETE` | `/my/tow-truck/privacy-consent` | Withdraws it. Rows are marked `revokedAt`, **never deleted** — the record of the period during which publication was consented to is the point. Idempotent (`{ revoked: 0 }` when there was nothing live). The driver's next dashboard load blocks again. 10/60s |
| `GET` | `/my/tow-truck/privacy-consent/history` | The caller's own consent history, projected: `policyVersion`, `acceptedAt`, `revokedAt`, `source`. `ipHash`, `userAgent` and `consentTextHash` are withheld — they answer a regulator's question, not a driver's |
| `GET` | `/my/free-routes` | Own routes, any status |
| `POST` | `/my/free-routes` | Requires `isActive` profile |
| `PATCH` | `/my/free-routes/:id` | Ownership-checked; force-reactivates to `ACTIVE` |
| `DELETE` | `/my/free-routes/:id` | Immediate hard delete, no grace period |
| `GET` | `/my/analytics` | Own overview cards + review/rating counters. `?period=LAST_7_DAYS\|LAST_30_DAYS\|LAST_90_DAYS` (default 30). No id anywhere in the URL — it comes from the JWT, so a driver can't even express a request for someone else's numbers. Re-checks `isActive` like `/my/tow-truck` |
| `GET` | `/my/analytics/charts` | Daily series for the same periods, zero-filled per day |
| `GET` | `/my/analytics/reviews` | Own reviews **including unmoderated ones**. `?status=CONFIRMED\|PENDING\|ALL&limit=` (limit capped at 100) |
| `GET` | `/my/analytics/ratings` | Star histogram 1→5 split confirmed/pending, plus both averages (`null`, not `0`, when there are none) |
| `GET` | `/my/subscription-plans` | `{ items: SubscriptionPlanApi[] }` — the plan on sale (one since 2026-12: a month, 5 000 ֏), straight from the constants in `backend/src/subscriptions/subscription-plans.ts` (no table, see § "Subscription payments"). `id` **is** the plan's code (`ONE_MONTH`; `FOUR_MONTHS` is retired and survives only on old rows) |
| `GET` | `/my/subscription-payments/status` | `{ status, paidUntil?, daysLeft, locked, paymentsEnabled, isActive, deactivationReason? }` — what the dashboard decides its gate from. `paymentsEnabled: false` (no Idram credentials) hides the whole driver-facing side and forces `locked: false` Read on every load, never cached in the session: a session lasts 30 days and a subscription does not |
| `GET` | `/my/subscription-payments` | Own payment requests, newest first, capped at 50 |
| `POST` | `/my/subscription-payments` | Body is `{ planId }` and **nothing else** — see § "Subscription payments". 10/60s. Answers the created record: amount, currency, months, `periodStart`/`periodEnd`, `status`, and the `towTruckId` the server derived. **409** while the driver is comfortably covered (`status === 'paid'`) — see § "Paying twice" |

### `?vehicleType=` on `GET /tow-trucks`

Powers `/manipulator` and `/tsanr-tehnika`. A parameter rather than a route of
its own, exactly like `city`/`district`/`region`/`zone` — this is the card
list, narrowed, and a second endpoint would be a second place for the card
shape, the rating join and the row cap to drift.

- **Narrows, never widens.** It is ANDed with whatever geography is asked for.
  Pushing it into the geography `OR` would turn `?region=kotayk&vehicleType=…`
  into "everything in Kotayk or every truck of that type in the country".
- **`manipulator` is a union**, not an equality: `vehicleType = 'manipulator'`
  OR `manipulator = true`. The question is asked twice at registration and
  either answer counts (`docs/taxonomies.md`). Writes derive the column now, so
  new rows agree; rows written before that do not.
- **Not validated against a member list**, on purpose: the vehicle-type
  taxonomy lives in the frontend and the backend stores the column as an opaque
  string. An unknown slug matches nothing, which is the honest answer.
- **Naming one of these two types is the only way to see them at all.**
  `manipulator` and `heavy-duty` are landing-page-only: omit `vehicleType` and
  `GET /tow-trucks` excludes them, because a request with no type is general
  discovery. This is why the exclusion is the last branch of `buildWhere` and
  not a line at the top — see `docs/taxonomies.md` § "Landing-page-only vehicle
  types".

`backend/test/vehicle-type-filter.spec.ts` covers all four.

### The driver's own placement — `/my/promotion`

A driver buys a placement — one of two products, `scope` — and refreshes it to
climb back up:

- `HOME` — «Իմ քաղաքում վերևում»: the top of their own town page. Ladder
  400/300/150/100 ֏ per day (marginal), 30 days = 6,000 ֏.
- `AREA` — «Ամբողջ սպասարկման տարածքում»: HOME, plus rank 3 (first after the
  local drivers) on every city/district page they name in their coverage. Ladder
  700/500/300/200 ֏ per day (marginal), 30 days = 11,000 ֏.
 Three routes, all behind `DriverJwtGuard`, all acting on the
caller's own truck — the id comes from the session, never from a body.

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/my/promotion` | `{ visible, blockedReason?, activeUntil?, lastRefreshedAt?, refreshesLeft, refreshesPerDay, maxDays, brackets, currency, area: { activeUntil?, maxDays, brackets } }`. The top-level `activeUntil`/`maxDays`/`brackets` are the HOME product (where they were before AREA existed); `area` is the AREA one. The refresh allowance is shared. `visible: false` only for a deactivated listing, and the dashboard renders nothing at all then. `blockedReason: 'no-subscription'` shows the block and sells nothing. `brackets` is the price ladder, sent so the page can price a day count without a second copy of the numbers |
| `GET` | `/my/promotion/payments` | The caller's own placement orders, newest first, every status: `{ id, scope, days, title, amount, currency, status, createdAt }[]`. The dashboard block's «Վճարումների պատմություն» |
| `POST` | `/my/promotion/payments` | Body `{ days, scope? }` (`scope` defaults to `HOME`) — **never an amount**; the price is `promotionPrice(days, scope)` on the server (`promotion-pricing.ts`). A new order **cancels the driver's older unpaid ones** in the same transaction (advisory-locked per driver), so only the newest is payable, and Idram's precheck re-validates it (`PromotionsService.isStillGrantable`: listing active, subscription live, days still fit — measured at the moment the order was made). Refused when the listing is deactivated, for a specialist vehicle (`blockedReason: 'not-listed'` — not on city pages), for `HOME` when the base is no city/district (`homeAvailable: false`), when there is no live subscription, or when `days > maxDays`. Answers with the row plus the Idram form |
| `POST` | `/my/promotion/refresh` | «Թարմացնել» — sets `featuredAt = now`, which is what the promoted block on a town page is ordered by. Six per Armenia calendar day; the check and the spend are one UPDATE. Answers with the fresh status |

**`maxDays` is bounded by the subscription.** A placement may not outlive the
access it decorates, so it is the distance from where the placement would start
— the end of a running one, or now — to the day the subscription runs out,
capped at `FEATURED_MAX_DAYS`. The two products never run on the same days:
HOME bought during AREA starts when AREA ends, and AREA bought during HOME
pushes the remaining home days behind itself — so BOTH products are measured
from the latest live end of either window. "Subscription" here means `paidThrough`, real
money: `coveredUntil` also counts the deadline an admin gives a driver who has
NOT paid, and that is a request for money rather than money.

**The payment is what grants days**, through Idram's callback — not the driver
returning to the site, which they may never do. The confirmation marks the row
PAID and extends the window in one transaction, and `providerTransactionId`'s
uniqueness is what makes a retried callback add nothing.

**The admin sees it in the same queue as a subscription.** `GET
/admin/subscription-payments/review` lists every PAID, unreviewed row of
either kind, with `kind` and a `planTitle` that reads «Առաջխաղացում ·
<product> · N օր» for a placement; `POST …/:id/review` ticks off either. The
admin card shows each running product as its own badge (`featuredUntil`,
`areaFeaturedUntil`).

The money lives in `SubscriptionPayment` with `kind: PROMOTION` — one ledger,
two products, because Idram's `EDP_BILL_NO` is our payment id and two tables
would collide. Every subscription-coverage query filters on `kind`, and a
promotion row leaves `periodStart`/`periodEnd` null so that even one that did
not would read it as granting nothing.

### `?seed=` and `?avoid=` on `GET /tow-trucks`

The listing's ORDER, for the two pages that are about one place — a town
(`?city=`) or a Yerevan district (`?district=`). Full reasoning in
`docs/architecture.md` § "The listing order is random"; the contract:

- **`seed`** is a 32-bit integer and is also the switch. Without it the
  response comes back in the database's own order, which is what the marz
  pages, the vehicle-type pages and the sitemap want. With it, the response is
  ranked (paid placement → ours → based here → everyone else) and shuffled
  inside each rank.
- **The place is not a parameter.** It is the `city` or `district` already
  being asked for. `?zone=` carries no base place — nobody is based on a road —
  so a corridor's list is one flat shuffle.
- **`avoid`** is a comma-separated list of ids, capped at 30
  (`TOW_TRUCK_LISTING_AVOID_LIMIT`): the order the caller was shown last time.
  The response is then guaranteed to put nobody who COULD have moved back where
  they were. Ids beyond the cap, and anything that is not an integer, are
  dropped rather than rejected — this travels in a URL a browser wrote.
- **Ordering happens after the row cap**, not in SQL. Correct while one
  geography's drivers fit in one response; it moves with pagination the day
  that stops being true.

`backend/test/listing-order.spec.ts` covers the ranks, the shuffle's uniformity
and the avoidance.

### General discovery hides two vehicle types

Applies to `GET /tow-trucks` with no `vehicleType`, `GET
/tow-trucks/coverage` and `POST /nearest`: none of
them return «Մանիպուլյատոր» or «Ծանր տեխնիկա» trucks. `GET /tow-trucks/:slug`
does — a specialist profile is a real page, linked from its landing page — and
so does every `/admin` endpoint.

The rule is the stored `vehicleType` alone, never `manipulator` /
`heavyEquipment`: a flatbed that also carries a crane is an ordinary evacuator
and stays in the town listings. Full reasoning, and the list of the five places
it is applied, in `docs/taxonomies.md`.

A consumer that genuinely needs every published truck — the sitemap is the only
one — asks for each listing in turn (the general one plus one per landing page)
and dedupes, rather than being handed a flag that turns the rule off.

### Subscription payments

A driver buys platform access from their own dashboard («Վճարումներ»). Two
things about this endpoint are deliberate and load-bearing.

**The request body is one plan code.** Not the price, not the number of
months, not the driver id, not the status:

```
POST /api/v1/my/subscription-payments
Authorization: Bearer <driver JWT>

{ "planId": "ONE_MONTH" }
```

The price and duration come from `subscription-plans.ts`, the driver from
`request.towTruckId` (the JWT — a driver cannot express a request to pay on
someone else's behalf), and the status from the column default. Sending any of
them anyway is a **400, not a silent strip**: the global `ValidationPipe` runs
with `forbidNonWhitelisted`, so a frontend that starts sending `amount` finds
out immediately instead of appearing to work while the server ignores it.

**The plans are constants, not rows.** Two plans that change roughly never are
static data, and this project keeps static data in typed constants (CLAUDE.md
§ "Core architectural decision"). What has to be server-side is the *price*,
and it is — the file is backend-only. `SubscriptionPayment.planCode` stores
which plan was bought, with no foreign key to point at.

**Nothing is charged automatically yet.** There is no payment provider wired
up, so a driver's own request lands as `PENDING` and grants nothing until a
person confirms the money arrived — see § "Confirming a payment" below.
`amount`, `currency` and `durationMonths` are copied onto each row at purchase
time rather than read back from the plan list, so a later price change cannot
rewrite what a driver was quoted.

### Confirming a payment

`SubscriptionPayment` is the **only** thing `/admin/payments` computes a
driver's status from. `TowTruck.lastPaymentAt` — the old single-timestamp
bookkeeping — is legacy, read and written by nothing; migration
`20260902140000_backfill_subscription_payments` copied every value it held
into a PAID row so no driver's status changed on the deploy.

That replacement was forced by the 4-month plan. The old rule counted days
since `lastPaymentAt` (25 → due soon, 30 → overdue), which encoded a monthly
cadence into the status itself: a driver who had paid for four months read as
**overdue on day 31**. Status now comes from `coveredUntil` — the furthest
`periodEnd` among that driver's PAID payments — so plan length stops mattering
(`subscriptions/subscription-status.ts`).

### Coverage has two sources, and only one of them is money

`coveredUntil = MAX(paidThrough, TowTruck.paymentDueAt)` — see
`resolveCoveredUntil`.

- **`paidThrough`** is the furthest `periodEnd` among PAID payments. Money.
- **`paymentDueAt`** is a deadline an admin set for a driver who has never
  paid, so that billing can start for them at all. A promise.

They are stored apart deliberately. Recording a promise as a PAID row would
put money that never arrived into the one table that answers "how much did we
earn" — the mistake the `LEGACY_MONTHLY` 0 ֏ backfill rows already made once.

Every status and lock decision reads `coveredUntil`. **Renewals read
`paidThrough`** (`AdminSubscriptionsService.grant`): stacking a new plan onto a
deadline would hand the driver the grace days a second time, as paid time they
never paid for.

MAX rather than a `??` fallback, and the difference is not cosmetic: a driver
whose coverage lapsed in August has a non-null `paidThrough`, so `??` would
return August and leave them locked no matter what deadline an admin just gave
them — the exact case the button exists for. MAX also makes a stale deadline
behind live coverage harmless, which is why nothing has to clear it when a
driver finally pays.

Two ways a payment becomes PAID, and a third coming:

| | Who | What it writes |
| --- | --- | --- |
| Driver requests | `POST /my/subscription-payments` | a PENDING row — grants nothing |
| Admin confirms | `PATCH /admin/subscription-payments/:id` `{ status: 'PAID' }` | flips it to PAID and **recomputes** the period |
| Admin records an offline payment | `POST /admin/subscription-payments` `{ towTruckId, planId, paidAt? }` | a PAID row directly |

And one way a driver becomes billable without any payment at all:
`PATCH /admin/subscription-payments/tow-trucks/:id/payment-due` writes
`TowTruck.paymentDueAt` and no row anywhere near the ledger.
| *(later)* the provider | its webhook | the same PAID row — nothing else changes |

Confirmation recomputes the window rather than honouring the one stored at
request time, because that one was a quote: days may have passed, and honouring
it would sell less than the plan says. It also **extends** live coverage
instead of restarting it (`renewalPeriod`), so renewing a week early is not a
week lost.

An admin picks a **plan**, never an amount — the price and duration come from
the same constants the driver was quoted from, so the two ways money gets
recorded cannot disagree about what a month costs.

### Being taken off the site

`PATCH /admin/tow-trucks/:id/active` requires a **reason** when deactivating
(`UNPAID` or `OTHER` — `DeactivationReason`), and it is not bookkeeping: it
decides whether that driver can sign in again at all.

| Reason | Login | What the driver sees |
| --- | --- | --- |
| `UNPAID` | allowed | Dashboard replaced by the payment block, with a dialog saying the page is off the site and to pay |
| `OTHER`, or none recorded | **refused, 403** | The login page shows the contact number and asks them to call |

The split exists because one of these is a bill the driver can settle alone and
the other is a decision only a person can undo. Refusing an `UNPAID` driver
would put the payment block — the only way out — behind the very login being
refused; issuing a session to an `OTHER` one would hand a banned driver a
working token back.

A deactivation recorded before this column existed reads as "no reason", and
login treats that as `OTHER`. Refusing is the safe direction: after the fact we
cannot tell a ban from an unpaid bill.

`login` answers **401** for every credential failure and **403** only here, and
the deactivation check deliberately runs AFTER the password comparison — so the
403 can never become an oracle for "this number exists and is banned". The
login page tells the two apart by that status code alone, which is why the
contact number lives in `frontend/constants/site.ts` (`CONTACT_PHONE`) and not
in the API's message.

Nothing else changed: `GET /my/tow-truck` still refuses a deactivated driver
outright, and every write path already went through that same check. The
dashboard learns *why* it cannot load a profile from
`GET /my/subscription-payments/status`, which carries `isActive` and the reason.

### When a subscription lapses

An `overdue` driver's dashboard is replaced by the payment block alone, and
`SubscriptionActiveGuard` refuses the same driver's **writes** at the API with
**402 Payment Required** — the profile edit, the coordinates edit, and posting,
editing or deleting a free route. Reads, the password change, the privacy
consent and every subscription route stay open: a paywall that also blocks
paying is a wall.

402 and not 401 on purpose. `apiFetch` treats a 401 on a `/my/*` path as an
expired session and signs the driver out (`repositories/apiClient.ts`), which
would eject someone whose session is fine and whose actual problem is a bill.

**`unpaid` is never locked — only `overdue`.** Both fail to clear a driver, but
one has never been billed at all: every driver an admin never marked paid, and
everyone who signed up before any of this existed. Locking that group would
take the platform's drivers offline on the deploy that ships it, for money
nobody ever asked them for. The rule is "you had it and it ran out"
(`isLockedOut`).

That is also why a driver who never paid has to be opted in one at a time:
«Դարձնել վճարովի» on their admin card sets `paymentDueAt` to exactly
`PAYMENT_DUE_SOON_WITHIN_DAYS` ahead, which drops them into `due-soon` on the
press and holds them there until it passes — warned every day, then locked.
One constant for the window and the grace, so the warning a driver sees and
the time they are given cannot drift apart.

**The button appears only for a driver who has never paid** — `hasPaidBefore`
on `AdminTowTruckSummary`, which is `paidThrough != null` for the page's
coverage read. Anyone with a confirmed payment behind them is already inside
the cycle: their own `periodEnd` drives their status and locks them when it
lapses, so a deadline would be stored and then ignored (coverage is a MAX).
The API enforces the same rule with a **409**, because a hidden button is a
suggestion and a guard is not. "Ever", not "covered today": restarting a driver
who paid in March and lapsed in April would hand them five more free days
instead of chasing the renewal.

Once money arrives from anywhere, `ListingRestorationService.afterPayment`
retires the deadline. That runs for every payer, outside the reactivation
check next to it — a driver who was never taken off the site still needs it
cleared, because the button that could clear it is now hidden for them.

Five days out — the same threshold `due-soon` already uses — the dashboard
shows a dismissible dialog naming the date. It reappears on every visit while
that window is open: it is the last thing standing between a driver and a
locked dashboard.

Nothing here touches the public site. An overdue driver's profile and free
routes stay listed; taking a driver off the site is still an admin's explicit
decision (`isActive`), exactly as it was.

**The whole paywall is off until the gateway is configured.** With
`IDRAM_REC_ACCOUNT`/`IDRAM_SECRET_KEY` blank, `getMyStatus` answers
`paymentsEnabled: false` and `locked: false`, `SubscriptionActiveGuard` refuses
nothing, and the dashboard renders no payment block and no reminder — while the
callback endpoint and `/admin/payments` stay fully live. This is what lets the
three URLs be registered with Idram before their credentials exist: the
backfill migration makes most of the existing fleet read as `overdue`, and
locking them out over a bill they have no way to settle is the one failure this
feature could not survive. Setting both variables switches it on with a
restart, not a redeploy — see `docs/deployment.md` § "Turning Idram payments
on".

### A payment can put a driver back on the site

`confirmPayment` reactivates a truck whose `deactivationReason` is **`UNPAID`**
— and only that one. The dashboard promises it in so many words («Վճարումը
կատարելուց հետո էջը կվերականգնվի»), and a promise the code does not keep is
worse than one never made: the driver pays, sees the same deactivated screen,
and cannot tell whether their money arrived.

`OTHER`, and `null` (deactivated before reasons were recorded), stay off until a
person decides otherwise. Letting them buy their way back would turn every
removal into a price, and after the fact we cannot tell a ban from an unpaid
bill — which is why login already treats `null` like `OTHER`.

Two things it will not do. It will not create a second **active** truck on one
login phone (the same check `AdminService.setTowTruckActive` makes — `phone` is
the sole login key and resolves with `findFirst`, so a duplicate silently
breaks one of the two drivers' sign-in); and it will not let its own failure
undo the payment. Both are logged at `error` for an admin to finish by hand,
and the confirmation stands either way — the money moved, and Idram reads the
response body, so throwing here would make it retry a payment already recorded.

Because it lives in `confirmPayment`, this covers the admin's manual "mark
paid" as well as Idram's callback.

### A confirmation is never refused for a bill that has left PENDING

Idram reads the response BODY and retries anything it did not hear `OK` from.
So a refusal the retry cannot clear is not a refusal — it is a payment that
never lands, plus an email loop for the merchant, while the driver is out the
money. Nothing moves a row back to PENDING, so any status-based refusal on the
confirmation was permanent.

Both routes into it are ordinary: an admin working `/admin/payments` while a
driver is on Idram's page, and either cancelling the request or confirming it
by hand. Now:

| Bill status when the confirmation arrives | Answer |
| --- | --- |
| `PENDING` | credited normally |
| `PAID` | `OK`, coverage untouched, and the transaction id stamped if the column is still null |
| `CANCELLED` / `FAILED` | credited anyway, logged at `error` |

Stamping the id on an already-PAID row is what makes accepting it safe rather
than merely quiet: it lets the payment be reconciled against Idram's statement,
stops the same transaction being credited again by an admin grant, and arms the
replay check so the next retry short-circuits.

The **preliminary** request still refuses anything but `PENDING` — there is
nothing to accept on an order that is finished or called off, and answering YES
would invite a charge against it.

### Confirming is serialised per driver

The period a confirmation grants starts from the driver's existing coverage
(`renewalPeriod`), so confirming is a read of `MAX(periodEnd)`, a calculation,
and a write. As three round trips, two confirmations for the SAME driver
interleave: both read `paidUntil = X`, both compute `X + duration`, both write
it — two payments, one month of coverage, because coverage is `MAX(periodEnd)`.
Two Idram callbacks, or a callback meeting an admin's manual confirmation, are
enough; a single Node process is enough.

`SubscriptionsRepository.confirm` now does the read, the arithmetic and the
write inside one transaction, behind `pg_advisory_xact_lock` on the tow-truck
id — the actual unit of contention, released when the transaction ends however
it ends, and never making two different drivers wait on each other. The date
arithmetic is passed in rather than reimplemented in SQL, so it stays in
`subscription-period.ts` where the clamping and leap-year cases are tested.

### `paidAt` on an admin grant is today or later, never the past

It names when the coverage **starts**, not when the cash changed hands, and
back-dating it silently sells less than the plan says: a month granted from
three weeks ago is a week of coverage, and far enough back it writes a
subscription that is already expired — recorded PAID, with the driver reading
as `overdue` the moment it is saved. Whatever the money did last week, the
access it buys begins when it is granted.

Forward-dating is allowed and is a real case: a driver pays now for a period
that starts later. It interacts with live coverage the same way everything else
does — `renewalPeriod` stacks the new period on the end of the current one, so
for a driver who has not lapsed the chosen date makes no difference at all.

Compared by Armenia's calendar DAY rather than by instant. `new Date('2026-09-08')`
is midnight UTC, which is 04:00 in Yerevan — an instant comparison would reject
today's own date for the first four hours of every Armenian day.

### Paying twice

`POST /my/subscription-payments` answers **409** when the driver's PAID
subscription runs for more than the warning window, and the dashboard disables
its plan buttons on the same condition. Since 2026-12 this reads **money
only** (`paidThrough`), not `coveredUntil`: the plan is what puts the driver's
own number on the site (§ "Whose phone the public site shows"), an admin's
deadline does not, so a driver covered only by a deadline must always be able
to pay.

Keyed on the status rather than on "has any coverage", which means the block
lifts by itself in the last `PAYMENT_DUE_SOON_WITHIN_DAYS` (5) days — exactly
the window the dashboard already spends telling the driver to pay. The rule
reads as one sentence: **you can pay when we are asking you to.** Blocking on
`paidUntil > now` instead would mean nobody could renew before running out —
every driver lapsing, getting locked out, and paying from behind the paywall
once a month, forever. That is a worse failure than the one being prevented.

**Creation only, never confirmation.** This refuses to START a payment. A
confirmation that arrives for an already-covered driver is still credited
(`renewalPeriod` extends from `paidUntil`, so no days are lost): by then the
money has moved, and refusing would take it and give nothing back. The same
applies to an admin grant, which is a correction and deliberately unrestricted.

### Whose phone the public site shows

Since 2026-12 a driver's **own** contacts are published only while they hold a
PAID subscription whose period has not ended. Every other driver — never paid,
lapsed, or covered only by an admin's deadline, «Մեր վարորդ» included — stays
listed, but every public response gives them the operator's number
(`PLATFORM_CONTACT_PHONE`, `+37477135466`) as `phone` and **no**
`secondaryPhone`, `whatsapp` or `telegram` keys at all.

- **Where:** `backend/src/tow-trucks/contact-visibility.ts`, applied in
  `TowTrucksService` (`GET /tow-trucks`, `GET /tow-trucks/:slug`, and the cards
  `POST /nearest-tow-trucks` and `/nearest-tow-trucks/live` reuse) and in
  `FreeRoutesService.listPublic`. One grouped query per response.
- **Why in the backend, before the caches:** hiding it in the browser would
  leave it in the JSON and the SSR payload; masking before the nearest and live
  caches is what keeps them holding only what any visitor may see.
- **Exempt:** the driver's own reads (`/my/*`, the driver app) and `/admin/*`.
- **The driver's dashboard** learns it from `contactVisible` on
  `GET /my/subscription-payments/status`, and shows the price next to it.
- **Contact notices:** a click on a masked number is still counted in the
  driver's statistics, but sends them no Telegram notice — the visitor dialled
  the operator.
- **An admin** sees the real numbers on the public site through
  `POST /admin/tow-trucks/contacts` (below), never through a variant of the
  public endpoints.

### Paying through Idram

Three URLs are registered with Idram, and which host each one lives on is the
whole design:

| | Who goes there | Host |
| --- | --- | --- |
| SUCCESS_URL `/payment/idram/success` | the driver's **browser** | `evakuators.am` |
| FAIL_URL `/payment/idram/failed` | the driver's **browser** | `evakuators.am` |
| RESULT_URL `POST /api/v1/idram/result` | **Idram's server** | `api.evakuators.am` |

**The two browser URLs are opened with a GET**, carrying `EDP_BILL_NO` and
`isReturn` as query parameters — confirmed against Idram's own test account
(`/payment/idram/failed?EDP_BILL_NO=12&isReturn=true` after pressing back on
their page), not inferred from the documentation, which only says the user is
"redirected" there. So no POST handling is needed on either page. `isReturn=true`
distinguishes a driver who walked back from a payment that failed, and is used
for wording only: they are query parameters on a public page, and the state that
matters is decided by the RESULT_URL callback.

The confirmation has to land where the database is, which is why RESULT_URL is
on the API and not the site. The two browser pages prove nothing — anyone can
open them — so the success page reads the real status back from
`GET /my/subscription-payments/status` and tolerates arriving before the
callback does.

**The flow.** `POST /my/subscription-payments` creates the PENDING row *and*
returns `gateway` — where to POST and what to POST. The browser submits that
form, Idram asks us to confirm the order (`EDP_PRECHECK=YES`), the driver pays,
and Idram posts the confirmation. Both callbacks hit the same URL and are told
apart by `EDP_PRECHECK`.

**The row exists before the handoff, and that ordering is required**: the
preliminary callback asks whether this bill is a real order, and there would be
nothing to answer with otherwise.

**The amount check is the security boundary.** The payment form is in the
driver's own browser, so nothing stops them editing `EDP_AMOUNT` to 1 before
submitting. Idram then asks us, before charging, whether that is really the
order — and refusing there is the entire reason a driver cannot buy four months
for one dram (`idramAmountMatches`).

**The reply body is what Idram reads**, not the status code: `OK` and nothing
else means accepted. So the endpoint always answers 200 in plain text and never
throws — a JSON error page from `AllExceptionsFilter` would be a perfectly good
refusal and a much worse thing to read in a provider's logs. Refusals are loud
in our logs instead.

Refusing has consequences by design: on the preliminary request it stops the
charge, and on the confirmation it makes Idram email the merchant address
rather than consider us notified.

Other things worth knowing:

- The confirmation's `EDP_CHECKSUM` is MD5 over seven fields joined by `:` with
  the **secret third, in the middle** — computed from the raw strings Idram
  sent, never from our own re-formatted values (`idram-checksum.ts`).
- The preliminary request carries **no checksum**, so it cannot be
  authenticated at all. Answering it is therefore strictly read-only.
- `EDP_TRANS_ID` is stored and unique. A gateway retries anything it did not
  hear `OK` from, so the same transaction arrives more than once by design — a
  replay answers `OK` and confirms nothing twice.
- `EDP_REC_ACCOUNT` is checked against ours, which is what keeps a test-account
  callback out of the production database.
- The body is read as a raw record, not a DTO: the global `forbidNonWhitelisted`
  pipe would answer 400 the day Idram adds a field, and payments would stop.
- With `IDRAM_REC_ACCOUNT`/`IDRAM_SECRET_KEY` unset, every callback is refused
  and no `gateway` is offered — a working deploy that cannot take card payments
  yet, the same convention `ROUTE_MATRIX_API_KEY` uses.

## Admin-authenticated (`Authorization: Bearer <admin JWT>`, `AdminJwtGuard`)

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/admin/registration-requests/:id` | One request, by id — what the review page at `/admin/registrations/:id` loads. Same shape as one element of the list below (one mapper, so the page and the card cannot disagree about a field). Not served from the list endpoint, which is paginated and status-filtered: a request reached by URL, by bookmark or after a reload may be in no page of it |
| `GET` | `/admin/registration-requests` | Query: `?status=PENDING\|APPROVED\|REJECTED`, `limit` (default 50, max 200), `offset`. Almost the raw Prisma row — the one mapped field is the coordinate pair: `latitude`/`longitude` are `Decimal`, which serialises to a **string** through decimal.js's own `toJSON()`, so they are converted to `number \| undefined` before they reach the wire (`admin-registration.mapper.ts`) |
| `POST` | `/admin/registration-requests/:id/approve` | Body: `ApproveRegistrationDto` — **the whole profile**, as the moderator last saw it. It extends the same `RegistrationProfileDto` the public form posts, and adds what only the platform can supply: `slug`, `capacityTons`, the base (`citySlug`/`districtSlug` + composed `locationName` + `regionSlug`), `description` and `serviceAreas`. `capacityTons`, `regionSlug` and the `serviceAreas` names are **resolved client-side** — the backend has no taxonomy and no geography. `latitude`/`longitude` are the box exactly as the moderator left it: omitting both means *no location*, not "keep the driver's" (the review page shows them the box), and sending one of the two is a 400. The coverage cap reads `regionSlugs` from **this body**, not the stored request, because the moderator can narrow the marzes on the page. → creates `TowTruck` from the body, re-points the request's photos at it, marks the request `APPROVED` and leaves every other stored column untouched as an audit trail. Returns `{ towTruckId, telegramLinkUrl }` |
| `POST` | `/admin/registration-requests/:id/reject` | |
| `GET` | `/admin/profile-changes` | Driver edits awaiting review. Each carries `fields`: **only what differs**, with raw values on both sides — the words for a service, a city or a vehicle type live in the frontend's static data (CLAUDE.md), so labelling is `utils/profileChangeLabels.ts`'s job |
| `GET` | `/admin/profile-changes/count` | `{ pending }` — shown next to the section heading |
| `POST` | `/admin/profile-changes/:id/approve` | Applies it by running the driver's own write path (`MyTowTruckService.applyUpdate`). Can legitimately fail: a photo may have been claimed elsewhere, an admin may have changed the truck's coverage while it waited |
| `POST` | `/admin/profile-changes/:id/reject` | Body: `RejectProfileChangeDto` — the reason is **required** (min 10 chars) and is shown to the driver verbatim |
| `GET` | `/admin/reviews` | Pending (`isApproved: false`) only. Query: `limit` (default 50, max 200), `offset` |
| `POST` | `/admin/reviews/:id/approve` | |
| `POST` | `/admin/reviews/:id/reject` | Deletes the review row outright |
| `GET` | `/admin/drivers` | The operator's call list: **active** drivers with their real contacts, `{ items, counts: { all, visible, hidden }, truncated }`. Geography filters are the public listing's (`city`, `district`, `region`+`regionCities`+`regionZones`, `zone`, `yerevan`) and match by coverage through the same `coverageClauses`; plus `search`, `vehicleType` (plain equality, specialist types included), `contact=visible\|hidden` (paid subscription running), `works24`, `partner`. Ordered «Մեր վարորդ» first, then free-in-the-app, paying, the rest; capped at 300 (`truncated`). `no-store` |
| `POST` | `/admin/tow-trucks/contacts` | Body `{ slugs: string[] }` (max 300) → `[{ slug, phone, secondaryPhone?, whatsapp?, telegram? }]` — the **real** contacts behind the drivers on a public page, for a signed-in ADMIN browsing the site (§ "Whose phone the public site shows"). `Cache-Control: no-store`. Its own endpoint rather than an admin flavour of the public ones because those are cached, and a cache cannot tell an admin from a visitor. The browser batches every card on a page into one call (`frontend/stores/adminContacts.ts`) and never redirects to the admin login on a 401 from it |
| `GET` | `/admin/tow-trucks` | Every truck, active or not (unlike the public `/tow-trucks` list). Query: `limit` (default 50, max 200), `offset` |
| `GET` | `/admin/tow-trucks/count` | `{ total, active, inactive }` — totals across the **whole table**, independent of the pagination above. `inactive` is `total - active`, never a third `count()`, so the three numbers can't disagree with each other. Declared before every `tow-trucks/:id` route in `admin.controller.ts` so the literal segment `count` can never be swallowed by an `:id` param — see `backend/test/admin.controller.count-route.spec.ts`, which asserts that ordering as a general rule, not just for today's route list. Powers the total shown next to "Էվակուատորներ" in the admin panel (`pages/admin/index.vue`) |
| `PATCH` | `/admin/tow-trucks/:id/active` | Body: `{ isActive: boolean }` — reversible |
| `PATCH` | `/admin/tow-trucks/:id/featured` | Body: `SetTowTruckFeaturedDto` — `{ isFeatured: boolean, days?: number }`, where `days` is **required when granting** (1-30, `FEATURED_MIN_DAYS`/`FEATURED_MAX_DAYS`) and ignored when revoking. Sets the `featuredAt`/`featuredUntil` window as well as the boolean — see `docs/data-model.md`. Puts the driver at the top of their OWN town or district page and nowhere else (`isPromotedAt`), with the window applied on read (`isFeaturedNow`) rather than the boolean trusted alone. A driver can buy this themselves too — see the `/my/promotion` routes |
| `PATCH` | `/admin/tow-trucks/:id/heavy-equipment` | Body: `{ heavyEquipment: boolean }` — whether this truck appears on `/tsanr-tehnika` (`?vehicleType=heavy-duty` ORs the type with this flag). Unlike `/featured` it changes public listing results. **Admin-only with no driver counterpart** — see `docs/taxonomies.md` § «Ծանր տեխնիկա». The response echoes the **derived** value: a truck whose `vehicleType` is already `heavy-duty` answers `true` whatever was sent, and nothing is written — so the panel must assign what came back, not what it sent |
| `PATCH` | `/admin/tow-trucks/:id/phone` | Body: `{ phone: string }` (`+374` + 8 digits). Corrects the main login phone — the driver's own dashboard can't touch this field. Rejected with 400 if another **active** truck already uses it (same uniqueness rule as approval) |
| `PATCH` | `/admin/tow-trucks/:id/coordinates` | Body `{ latitude, longitude }` — same `SetCoordinatesDto`, same rule and same messages as the driver's route above, deliberately shared so the two audiences can never validate one value differently. Unlike `/phone` this is **not** an admin-only field: it exists so support can fix a pair pasted in the wrong order without asking the driver to log in. Works on deactivated trucks too |
| `PATCH` | `/admin/tow-trucks/:id/primary-area` | Body `{ citySlug? \| districtSlug?, regionSlug?, locationName }` — the truck's **base**, i.e. the one place it works out of, as opposed to the list of places it covers. Exactly one of city/district, and it must be one of the truck's own served areas: `assertPlacementIsServed` also rejects a corridor sent as a *city* and a district sent as a city. `regionSlug` is nulled for a Yerevan district (pseudo-region). `locationName` is the composed label («Վարդենիս, գյուղ Շատվան») — the backend has no geography and stores it verbatim. Not cosmetic: city listings rank locally-based drivers first. See `docs/locations.md` § "The base". `routeSlug` names a served road corridor as the base: it is validation-only and never stored, and the placement is written empty with the corridor's name as `locationName` — see `docs/locations.md` § "A driver can be based on a road" |
| `PATCH` | `/admin/tow-trucks/:id/service-areas` | Body `{ slug, citySlug?, districtSlug?, regionSlug? }` — removes **one** served area. Takes the slug to drop, never the resulting list, so it can only shrink coverage; that is why it is the one `serviceAreas` write path with no coverage-cap check (applying it would make legacy over-limit drivers the only ones an admin could not trim). Refuses the last remaining area — an empty list matches no filter, so use `/active` to hide a driver. The placement fields are read **only** when the removed area is the truck's own `citySlug`/`districtSlug`, and are rejected if they name something outside the remaining areas; otherwise they are ignored, so a removal can never double as a relocation. Returns the coverage read back from the row. See `docs/locations.md` § "An admin can remove a single area" |
| `DELETE` | `/admin/tow-trucks/:id` | Irreversible — cascades to images (DB row + file on disk), reviews, free routes, and both analytics tables |
| `POST` | `/admin/tow-trucks/:id/telegram-link` | (Re)generates the Telegram link — same underlying call whether the truck has never linked or is switching accounts. Tapping it also mints and sends a password if the driver has none of their own yet |
| `POST` | `/admin/tow-trucks/:id/reset-password` | Revokes the driver's password and arms a fresh link in **one** write — `{ telegramLinkUrl, hadPassword }`. Sends nothing itself; the new temporary password is minted when the driver taps, by the same `handleStart` path as onboarding, so there is no second password-minting code path. The old password stops working immediately, which is deliberate (the button also answers a leaked password, not just a forgotten one) and is why the panel's confirm names the lockout. Never messages an already-linked chat even though it could — a driver who lost their Telegram is exactly who needs this. `telegramChatId` is untouched. See `docs/auth-and-security.md` § "The admin reset" |
| `GET` | `/admin/tow-trucks/broadcast-candidates` | Read-only — active, Telegram-linked drivers the admin broadcast can currently reach. The panel lists these with checkboxes so recipients are chosen before anything is sent |
| `POST` | `/admin/tow-trucks/broadcast-message` | Body `{ message: string, towTruckIds: number[] }` — sends `message` verbatim, no button, to **exactly** the drivers named — required and non-empty, there is no "send to everyone" shorthand, because a Telegram message cannot be unsent and staging's database holds real drivers' real chat ids. `message` capped at `TELEGRAM_MESSAGE_MAX_LENGTH` (4000, both sides — see CLAUDE.md § "Manual sync points"), comfortably under Telegram's own 4096-character `sendMessage` limit. `towTruckIds` intersected with the live active+linked candidate list. `{ sent, failed: [{ id, slug }], skipped }`. See `docs/auth-and-security.md` § "The admin broadcast" |
| `GET` | `/admin/tow-trucks/export.csv` | Every driver, active and deactivated, as an Excel-safe CSV (UTF-8 BOM, CRLF). Six columns and no more — «Անուն Ազգանուն», «Հեռախոս», «Զանգեր (ընդամենը)» (`PHONE_CLICK` only, not every contact tap), «Ուղղորդումներ (ընդամենը)» (`DispatchReferral` rows), «Հիմնական գտնվելու վայրը» (`locationName`, composed on the frontend when the base was set) and «Մեր վարորդը» (`isPartner`, Այո/Ոչ). Both counters are all-time: the sheet carries no period selector, so a windowed number would be uninterpretable a week later. Columns live in `analytics/admin-drivers-export.rows.ts` |
| `GET` | `/admin/tow-trucks/:id/analytics` | Same four reports as the driver's `/my/analytics*`, for any truck — **including deactivated ones** (an admin usually wants exactly that history). Served by the same `AnalyticsDashboardService`, so admin and driver can never see differently-computed numbers. See `docs/analytics.md` |
| `GET` | `/admin/tow-trucks/:id/analytics/charts` | |
| `GET` | `/admin/tow-trucks/:id/analytics/reviews` | |
| `GET` | `/admin/tow-trucks/:id/analytics/ratings` | |
| `GET` | `/admin/site-analytics` | Site-wide traffic, no tow truck involved: visits + Free Routes views, each as distinct people and as daily-summed visits, for `?period=` and all time. Also `callers` — distinct people who pressed "Զանգահարել" on ANY truck's profile in the period, plus daily-summed and all-time call totals; read platform-wide from the per-truck analytics tables with no `towTruckId` filter, not from the site-visit tables above. The only report in the analytics module that isn't scoped to a driver, which is why it has its own controller. See `docs/analytics.md` § "Platform-wide active callers" |
| `GET` | `/admin/dispatch/candidates` | Who to offer a job in this place to. Query: `slug`, `name`, `type` (`city\|district\|region\|route`), optional `filter` (`all\|never-dispatched\|featured\|long-wait`) and, **for a marz only**, `regionCities`/`regionZones` as comma-separated slugs. The place travels as slug + name + type rather than an id because the taxonomy is static TypeScript and there is nothing to resolve an id against; the marz expansion is sent for the same reason the public region listing sends it — the backend has no geography, and almost no driver stores a marz, they list its towns. Query params are validated by hand here, not by a DTO: a GET's query is not covered by the global `ValidationPipe`'s body handling. Returns `{ place, items }`, each item carrying a `tier` — see § "The dispatch screen" |
| `POST` | `/admin/dispatch/candidates-by-coordinates` | Who is **closest to a point**, by **road**. Body: `{ latitude, longitude, filter? }`. A POST with a 200, not a GET, for the same reason `POST /nearest-tow-trucks` is one: a GET would write the exact coordinates into nginx's `access.log`. Coordinates go through the same `IsLatitudeValue`/`IsLongitudeValue` decorators as every other coordinate-accepting DTO, plus `assertWithinArmenia` in the service. Returns `{ latitude, longitude, items, routed }` **nearest first**, each item carrying `distanceMeters` and, unlike the route above, **no `tier`** — a bare coordinate has no named place to be local to. Two steps, like `POST /nearest-tow-trucks`: PostGIS picks up to 30 candidates within 150 km (straight line, free, a good FILTER), then one route-matrix call ranks them (a good RANKING — a driver 3 km away across a gorge is further by road than one 6 km away on the highway). It draws on the **same** global daily ORS budget as the visitor search (`ROUTE_ORS_DAILY_QUOTA`, `backend/src/routing/routing.constants.ts`) — one key, one count, first come first served. `routed: false` means the budget was spent or the provider failed: the straight-line order stands, nothing errors, and the screen says the distances are straight-line. A destination ORS cannot route keeps its own straight-line number rather than being dropped. Specialist vehicle types are excluded here (but not from the place search) — see § "The dispatch screen" |
| `POST` | `/admin/dispatch/referrals` | «Ուղղորդել» — the driver took this job. Body: `towTruckId`, the place (`locationSlug`, `locationName`, `locationType` — all three or none; with none, `routeFrom` is required), **`source`** (`SITE`: the customer called from this driver's card; `ADMIN`: the operator chose the driver) optional **`orderAmount`** (whole ֏) and optional **`routeFrom`** / **`routeTo`** (free text, for the message the operator sends the driver — `frontend/utils/referralMessage.ts`). With an amount the commission is computed and stored at once (`dispatch/referral-commission.ts`: 1 000 ֏ up to 14 000 ֏, 8% rounded to 100 ֏ above). The admin id comes from the token |
| `GET` | `/admin/dispatch/referrals` | `?status=no-amount\|unpaid\|paid`, `search`, `towTruckId` → `{ items, summary: { noAmount, unpaidCount, unpaidTotal } }`, newest first, max 300. Powers `/admin/referrals` |
| `GET` | `/admin/dispatch/referrals/export.csv` | The same filters as the list, as an Excel-ready CSV (UTF-8 BOM), oldest first, with a total row: amounts and the commission still owed. Columns: `dispatch/referral-export.rows.ts` |
| `PATCH` | `/admin/dispatch/referrals/:id/amount` | `{ orderAmount }` — sets the amount and recomputes the commission. **409** once the commission is paid |
| `PATCH` | `/admin/dispatch/referrals/:id/paid` | `{ paid: boolean }` — the driver paid the commission (or undo). **409** while no amount is set |
| `GET` | `/admin/subscription-payments/plans` | The same plan constants the driver's dashboard reads — so the admin's «record a payment» picker cannot drift from what is on sale |
| `GET` | `/admin/subscription-payments/pending` | Every request waiting on a decision, oldest first, each with the driver who made it |
| `POST` | `/admin/subscription-payments` | Records an off-platform payment as PAID. `{ towTruckId, planId, paidAt? }` — a plan, never an amount. `paidAt` is when the coverage STARTS: today or later, and a past date is rejected (see § "Paying twice" for why) |
| `PATCH` | `/admin/subscription-payments/:id` | `{ status: 'PAID' \| 'CANCELLED' }`. Guarded against two admins deciding the same request — the second gets a 409, not a silent overwrite |
| `PATCH` | `/admin/subscription-payments/tow-trucks/:id/payment-due` | `{ due: boolean }` — «Դարձնել վճարովի» on the driver's admin card. Starts billing a driver who has never paid by writing `TowTruck.paymentDueAt` exactly `PAYMENT_DUE_SOON_WITHIN_DAYS` (5 days) ahead; `false` clears it. **No date parameter**: any other distance would put the driver in `paid`, told their subscription is active when they never bought one. **409** when the driver has EVER had a confirmed payment, since coverage is a MAX and the deadline would be stored and then ignored — the same rule that hides the button. `false` is always allowed, whatever their history, so a misclick can be undone. Writes nothing to `SubscriptionPayment` — the `:id` here is a tow truck, not a payment |

### Reviewing a registration

Approval used to be a verdict on a stored record: the body carried four fields
the registration could not contain (slug, base, coordinates, description) and
`approve()` copied every other column straight off the `RegistrationRequest`. A
moderator who spotted a misspelt surname or a phone with a digit missing could
only approve it wrong and repair it afterwards through half a dozen separate
PATCH endpoints, or reject a real driver and ask them to type the form again.

It is now a form. `/admin/registrations/:id` renders the registration form
pre-filled from the request, editable, and **what is submitted is what gets
created**. Three things follow, and each looks like a bug if you do not know it:

- **The stored request is never edited.** It keeps the driver's original
  submission verbatim — the only surviving evidence of what was actually sent —
  and approval changes exactly one field on it, `status`.
- **There is no draft.** Nothing persists until approval, so leaving the page
  discards the edits. A half-corrected request is not a state anyone should be
  able to observe.
- **Rejecting discards them too**, so a rejected request reads as what the
  driver sent.

The field parity between the two forms is structural on both sides, because
nothing else would hold it: one `RegistrationProfileDto` that both
`CreateRegistrationDto` and `ApproveRegistrationDto` extend, and one
`RegistrationFormFields.vue` that both `/register` and the review page render.
Adding a question to either side is one edit; adding it to one form only is not
expressible. `frontend/tests/registrationFormParity.spec.ts` guards the frontend
half.

Photos are the one thing the review page cannot change — a moderator neither
uploads nor replaces them — which is why `imageIds` is on
`CreateRegistrationDto` alone.

### Driver edits are moderated

A driver's dashboard used to write straight to `TowTruck`. Approval reviewed a
listing once, at registration, and never again — so a driver could raise their
stated capacity, claim coverage they do not serve, or rewrite their description,
and it was live before anyone saw it. `UpdateMyTowTruckDto` documented that
trade-off and named this as the place to undo it.

A save now **queues**. `PATCH /my/tow-truck` creates a `ProfileChangeRequest`
holding only the fields that differ, and the live profile is untouched until a
moderator approves.

Four properties are worth knowing before changing anything here:

- **Approval runs the driver's own write path.** `MyTowTruckService.applyUpdate`
  is the exact code that used to run on save. Re-implementing the write on the
  admin side would mean two places that derive `manipulator`, two that decide
  what an empty string means, and two that check the coverage cap — and an
  approved edit would end up stored differently from the same edit written
  directly.
- **Comparing a stored value is not `JSON.stringify`.** `TowTruck.serviceAreas`
  is a `jsonb` column, and jsonb does not preserve key order — it stores keys
  sorted by length then bytewise, so `{slug, name, type}` goes in and
  `{name, slug, type}` comes out. Comparing the JSON text therefore reported a
  coverage change on **every** save, with a before and after that read
  identically to a moderator. The comparison is key-order-insensitive, and
  `backend/test/profile-change-jsonb.spec.ts` proves the round trip against a
  real Postgres, because nothing short of one can see it.
- **Only the diff is stored, and only the diff is shown.** A corrected phone
  number is a one-key object and one line in the panel. Queuing the whole form
  would also mean approving it rewrote thirty columns to values they already
  held, silently clobbering anything an admin had changed in the meantime.
- **One pending request per truck**, enforced by a partial unique index
  (`WHERE status = 'PENDING'`). Saving again replaces it: two queued edits have
  no defined order, and applying them in arrival order produces a profile
  neither describes.
- **Everything is re-checked at approval**, not trusted from submission time.

The queue is deliberately separate from `registration-requests`: one decides
whether a driver joins the platform, the other whether a change to a published
listing goes live.

Rejection requires a reason, which the driver receives in Telegram and sees on
their dashboard. An unexplained refusal leaves them to guess which change was
the problem, and the likeliest next move is to submit the same thing again.

### The dispatch screen

`/admin/dispatch` answers one question under time pressure: somebody is on the
phone saying where they are, and the operator has about twenty seconds to name
a driver. Two endpoints answer it two ways, and the difference between them is
the whole design.

**By place** (`GET /admin/dispatch/candidates`) is the common case — the
customer says a place name. Every active driver who has anything to do with it
comes back, grouped into three **tiers**:

| Tier | Means | Decided by |
| --- | --- | --- |
| `local` | based there | `districtSlug`/`citySlug`/`regionSlug` |
| `visiting` | named it among the areas they serve | `serviceAreas` |
| `nationwide` | declared the whole country | `servesAllArmenia` |

A driver the place has nothing to do with tiers as `null` and is dropped. The
distinction costs nothing to compute because the data already draws it, and it
is what the operator actually asks for: show me the local ones first, then the
ones who would drive out.

**By coordinates** (`POST /admin/dispatch/candidates-by-coordinates`) is for
the customer who cannot name where they are but can drop a pin. There is no
place, so there is no tier — a flat list ordered by road distance,
with `distanceMeters` on every row. Four decisions differ from the place
search, each deliberate:

- **Straight-line, never routed.** The customer-facing `/nearest-tow-trucks`
  buys road distances from OpenRouteService against a metered daily budget
  (`docs/nearest-search.md`). This screen does not touch it: the operator
  applies their own judgement on top of the number anyway, and two features
  racing for one shared quota is not a trade worth making for a ranking that
  is already advisory.
- **Specialist vehicle types are excluded** («Մանիպուլյատոր», «Ծանր
  տեխնիկա» — `SPECIALIST_VEHICLE_TYPES`). A place search is a fair question to
  a manipulator driver; "who is closest to this exact point" is almost always
  someone looking for a general evacuator, the same case the public nearest
  search reasons about. The filter sits inside the SQL, not after it, so the
  limit cannot silently return fewer drivers than asked for.
- **PostGIS does the work**, through the same `location` geography column and
  partial GiST index the public search uses: `ORDER BY location <-> point`
  bounded by `ST_DWithin`. 150 km radius, 30 results
  (`dispatch.constants.ts`). The query returns ids and distances only — the
  rows themselves come back through the ordinary typed path, so the two
  searches cannot drift into showing different fields for the same driver.
  Prisma's `id: { in: [...] }` does **not** preserve order, so the service
  re-sorts by the distance map afterwards.
- **No referral can be recorded from it.** `POST /admin/dispatch/referrals`
  needs `locationSlug`/`locationName`/`locationType`, and a raw coordinate is
  none of the four `DispatchLocationType` kinds the platform tracks. Inventing
  a fake city for the record would put fiction in the history that answers
  "what did my subscription buy me", so the coordinate list offers the phone
  button only, and the referral is logged the normal way once the place name
  is known — which, in practice, the customer gives once a call is under way.

**The subscription is shown, never filtered on.** The obvious rule — only
paying drivers get dispatched — would have made the screen empty on the day it
shipped: payments are gated behind merchant credentials, so almost every driver
still reads `unpaid` because nobody has ever billed them. The status travels as
a badge and the operator decides. Turning it into a filter is one `where`
clause once the fleet is actually subscribed.

**`filter` is shared by both searches** and reads only fields that already
exist: `never-dispatched` (no referrals ever), `featured` (through the
`featuredUntil` window, not the raw boolean), `long-wait` (nothing for
`DISPATCH_LONG_WAIT_DAYS` = 30, the billing cycle — the driver to surface
*before* the renewal conversation, not after). `never-dispatched` and
`long-wait` deliberately do not overlap: a driver who has never had anything is
a separate and more urgent case, and merging them hides the smaller list inside
the larger.

All three routes are admin-only through the class-level `AdminJwtGuard`, and
that is load-bearing rather than routine: the candidate list hands back every
active driver's name and phone number together with how much work each has been
given. A public variant of it is not a smaller feature, it is a data export.
`backend/test/dispatch-admin-only.spec.ts` pins the guard at class level and
fails if a future route relies on a per-method one instead.

## List vs detail — two different shapes on purpose

`GET /tow-trucks` used to return the **full profile** of every truck, which meant
one unauthenticated request handed out every driver's secondary phone, WhatsApp,
Telegram and email — the platform's entire contact database — plus descriptions,
price tables, plate numbers and every photo URL that no card renders.

There are now three shapes, and which one you get depends on the endpoint:

| Shape | Endpoints | Contains | Size |
| --- | --- | --- | --- |
| **Coverage** | `/tow-trucks/coverage` | base location, service-area slugs, `works24Hours` | ~230 B/truck, **no personal data** |
| **Card** | `/tow-trucks` | what a listing card renders: main phone, vehicle summary, services, service areas, one thumbnail | ~1.1 KB/truck |
| **Full** | `/tow-trucks/:slug`, `/my/tow-truck` | everything | ~2.0 KB/truck |

Measured on a representative fixture: the card is 54% of the old list row and
the coverage record 11%.

**The card carries exactly one way to reach a driver — the main phone**, which
is the button it renders. WhatsApp, Telegram, email and the secondary phone are
all profile-only, because `TowTruckContactActions` (the component with those
buttons) is mounted only on `/tow-trucks/:slug`; the card is a deliberate
lightweight teaser with a single «Զանգահարել» link.

`whatsapp` was the exception for a while, kept on the stated justification that
"the card has a WhatsApp button". It did not and never had one — so the field
was published for every driver in bulk, from an unauthenticated endpoint, in
exchange for nothing. That is the same failure the narrowing above was done to
fix, surviving in one field because the justification was never re-checked
against the component. **If a contact channel is added to the card, add the
field back with it — not before**, and `backend/test/card-shape.spec.ts`
asserts the rule.

The narrowing is a Prisma `select`, not a post-mapping step — the omitted
columns are never read off disk, and a list query loads one image row per truck
instead of all of them.

**`plateNumber` is withheld whenever `showPlateNumber` is false**, at the mapper.
It used to be sent regardless and merely hidden by the UI, so a driver who opted
out had it published anyway, one "view source" away.

**`location.latitude` / `location.longitude` are withheld from every public
response**, at the same mapper and for the same reason. `toTowTruckApi` takes an
`includeCoordinates` option that defaults to **false**, so the public profile
gets nothing and only `GET /my/tow-truck` (the driver's own) opts in; the card
and coverage shapes have no such field at all, and the admin list carries them
only because it is behind `AdminJwtGuard`. The default is `false` rather than
`true` so a caller added later leaks nothing until someone writes the flag and
has to justify it. When a distance feature eventually needs these, what it needs
is a *distance* — a number the backend can return without handing out the point
it was computed from.

### `appStatus` — «Ազատ է / Զբաղված է» (2026-11-19)

Both the card and the profile carry an optional `appStatus: 'FREE' | 'BUSY'`,
read from the driver app's live state **at request time** (one raw-SQL query per
page, `backend/src/tow-trucks/app-status.ts`). It is not pushed and not refreshed
while a page stays open. The key is **absent** — not `null` — for:

- a truck with no ACTIVE `FleetDriver` (no app), or a suspended app access;
- a driver who is Offline (`wantsOnline = false`), including auto-offline;
- a driver silent for over 7 days, or blocked from orders by an operator;
- every truck while `LIVE_DISPATCH_ENABLED` is not `true`.

`BUSY` = an open `OrderAssignment` or `externalBusy`; otherwise an Online driver
is `FREE` — including one whose phone lost connection (owner's decision; auto-
offline handles a phone that stopped receiving offers). It publishes the two
words only: no location, order or timestamp. A failing query never fails the
listing — cards go out without the key. Real-Postgres test:
`backend/test-live/app-status.integration.test.ts`.

## Pagination

- **Public listing** — `limit` defaults to 200 and is capped at 200, with an
  optional `offset`. There is no pagination envelope: responses stay bare arrays
  and the frontend filters them client-side, which is correct as long as one
  geography's trucks fit in one response (an Armenian city has dozens, not
  thousands). `TowTrucksService.list()` logs a warning when a response actually
  hits the cap — that is the tripwire saying filtering and pagination now have to
  move server-side, because client-side filtering would otherwise silently hide
  matches on later pages.
- **Sitemap** — the one consumer that must see every truck, so
  `server/routes/sitemap.xml.ts` walks pages with `limit`/`offset` rather than
  being truncated at 200.
- **Admin listings** — real `limit`/`offset` pagination with a "load more"
  button. These are the tables that grow without bound (registration requests are
  kept forever as an audit trail) and nothing about them is filtered
  client-side, so offset paging is both necessary and safe here.
- **Totals for a paginated admin list** — a separate `.../count` endpoint
  (see `/admin/tow-trucks/count` above), not a `total` field bolted onto the
  paginated response. The list is refetched a page at a time and would
  otherwise recompute a total on every "load more"; the count is one cheap
  query that only needs to run once per page load and after an action that
  actually changes it. If another admin list grows a "how many exist"
  requirement, follow this shape rather than inventing a pagination envelope.

## Response shape conventions

- List endpoints return bare arrays, not `{ data: [...] }` wrappers.
- Mutation endpoints that "create" something return the created/updated
  resource's shape (or a minimal `{ id, ...changedFields }` for
  status-flip-style actions) — check the specific controller method's return
  type rather than assuming a blanket convention.
- Validation errors (`class-validator` failures) come back as NestJS's
  default 400 shape (`{ statusCode, message: string[], error }`) — the
  frontend's `apiFetch()` wrapper doesn't do anything special with this, it's
  handled ad hoc at each call site via `FetchError` (see `frontend/pages/
  login.vue`'s `extractErrorMessage()` for a typical pattern).
