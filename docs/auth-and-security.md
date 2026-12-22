# Auth & security

Two completely independent auth systems, deliberately using **separate JWT
secrets** (`ADMIN_JWT_SECRET` vs `DRIVER_JWT_SECRET`) so compromising one
token type can't be used to forge the other.

## Admin auth

Classic email/password → JWT. `User` model, `role: ADMIN` (the only role that
exists). No self-registration — accounts are created by running
`npm run admin:create -- <email> <password>` on the server (upserts by
email, so it doubles as "reset password").

Flow: `POST /api/v1/admin-auth/login` (`AdminAuthService.login`) → bcrypt
compares against `User.passwordHash` → signs a JWT (`{ sub, role }`, 24h TTL,
secret = `ADMIN_JWT_SECRET`) → frontend stores it in `localStorage`
(`frontend/stores/adminAuth.ts`) and attaches it as `Authorization: Bearer`
on every `/admin/*` call.

Timing-attack mitigation worth knowing about: when the email doesn't match
any user, `login()` still runs `bcrypt.compare()` against a hardcoded dummy
hash (`DUMMY_HASH` in `admin-auth.service.ts`) before rejecting — otherwise
"unknown email" would respond measurably faster than "wrong password",
letting an attacker enumerate valid admin emails by timing alone.

`AdminJwtGuard` validates the token on **every** `/admin/*` request,
independent of nginx — so the guard is the real security boundary even if
nginx config changes or the app is accessed via an unexpected path.

### Admin 2FA — a second, dedicated Telegram bot

`POST /admin-auth/login` no longer always returns a token. Once an admin has
linked Telegram (see below), password success returns `{ requiresCode: true }`
instead, and the frontend must call `POST /admin-auth/verify-code` with the
6-digit code sent to that admin's Telegram before a JWT is issued
(`AdminAuthService.verifyCode`, mirrors the driver OTP logic almost exactly:
`AdminOtp` model, 5-minute TTL, 5 max attempts, `timingSafeEqual` compare).

This uses a **separate bot** from the driver-facing one
(`ADMIN_TELEGRAM_BOT_TOKEN` / `_BOT_USERNAME` / `_WEBHOOK_SECRET`, all
independent from the `TELEGRAM_*` driver bot vars) — see
`AdminTelegramService`, `AdminTelegramWebhookController`
(`POST /admin-telegram/webhook`). Fully optional: if unconfigured,
`AdminTelegramService.isConfigured` is `false`, `sendMessage()` is a no-op,
and login stays single-factor exactly like before this feature existed.

Linking an admin's Telegram (equivalent of the driver's approval-time
link-generation, but manual since there's no admin-of-the-admin UI):

```bash
npm run admin:telegram-link -- admin@evakuators.am
```

prints a one-time `t.me/<bot>?start=<token>` link (7-day expiry, same
token/expiry/unique-constraint-safe-linking pattern as
`TowTrucksRepository.linkTelegramChat` — see
`AdminUserRepository.linkTelegramChat`). The admin taps it, the webhook links
`User.telegramChatId`, and from that login onward `requiresCode` is always
`true` for that account. A freshly `admin:create`-d account that hasn't
linked yet is deliberately never locked out — 2FA only turns on once linked.

`ADMIN_TELEGRAM_ALLOWED_CHAT_IDS` (comma-separated numeric chat ids) locks the
bot down further: `AdminTelegramWebhookController` checks it before anything
else, even before parsing `/start` or touching the DB — a disallowed chat
gets no reaction whatsoever (no reply, just a server-side log line), so it
can't even confirm the bot exists or does anything. This means a leaked or
guessed link token from `admin:telegram-link` is still useless to anyone
whose chat id isn't on the list. Empty (default) = unrestricted, so this is
opt-in hardening on top of the token, not a replacement for it.

The same bot also fires a best-effort notification
(`AdminNotificationService.notifyNewRegistration`, called from
`RegistrationService.submit`) to every linked admin whenever a new
registration request comes in — name, phone, vehicle, and a button back to
`/admin`. No geography in the message (backend has none — see CLAUDE.md);
open the panel for full details. A Telegram failure here is logged and
swallowed, it never fails the registration submission itself.

## Driver auth — phone + password

`POST /api/v1/driver-auth/login` (`DriverAuthService.login`) → looks the truck
up by `phone` (exact match, `findActiveByMainPhone`) → `bcrypt.compare` against
`TowTruck.passwordHash` → signs a 30-day JWT (`{ sub: towTruckId }`, secret =
`DRIVER_JWT_SECRET`) → frontend stores it in `localStorage`
(`frontend/stores/driverAuth.ts`) and attaches it as `Authorization: Bearer` on
every `/my/*` call.

Same timing-attack mitigation as admin login: an unknown phone number still pays
a `bcrypt.compare()` against `DUMMY_HASH`, and unknown-number / no-password /
wrong-password all return the **same** message. Otherwise this endpoint would
report which of the phone numbers the site publishes are also accounts.

Rate limiting is the only thing in front of the password: 10/min per IP
(`@Throttle` on the controller). There is deliberately **no per-account
lockout** — the lookup key is a phone number printed on every card, so a lockout
keyed on it would let anyone lock any driver out of their own account.

### Where a driver's password comes from

Not from the website's registration form, and not chosen by an admin. **One
exception (2026-11): a driver who signs up in the driver app chooses a password
there** (`CreateAppRegistrationDto`); its bcrypt hash waits on the request and
`AdminService.approve` moves it onto the truck with `mustChangePassword: false`
— row 3 of the table below, so the Telegram link generated at approval touches
nothing. It is worth exactly the moderation behind it (an admin calls the
number before approving; there is no SMS check). See
`docs/live-dispatch/11-driver-access.md`. Otherwise it is minted in exactly one
place: `TelegramWebhookController.handleStart`, the moment a driver
taps their one-time `t.me` deep link, calls
`DriverAuthService.issueTemporaryPassword()` and sends the result as a second
Telegram message. That is the only channel where we are already talking to
someone we have reason to believe is the right driver.

`TowTruck.mustChangePassword` governs everything downstream:

| State | Login | Dashboard | Telegram re-link |
| --- | --- | --- | --- |
| `passwordHash` null | impossible | — | mints a password, sends it |
| hash + `mustChangePassword: true` | works | blocks on the change form | mints a **new** password, sends it |
| hash + `mustChangePassword: false` | works | normal | **touches nothing, sends nothing** |

That last row is the security boundary of the whole handover, and
`issueTemporaryPassword()` returning `null` (rather than throwing) is what
enforces it — the caller cannot tell "we refused" from "there was nothing to
send". Tapping a Telegram link proves possession of a **link**, not of an
identity (see the linking section below), so once a driver owns their password,
re-linking must never be a way to reset it.

The re-issue in the middle row is deliberate too: a driver still holding OUR
password gets a fresh one rather than the same one again, which retires a value
that has been sitting readable in a Telegram chat they may since have lost.

### The admin reset — how a driver gets back into row 1

`POST /admin/tow-trucks/:id/reset-password`
(`AdminService.resetDriverPassword`). The panel's «Զրոյացնել գաղտնաբառը»
button. It does not mint anything: it moves the row **back to the top state of
the table above** — `passwordHash` null, `mustChangePassword` false — and arms a
fresh link. The password then comes from the same place it always does, when the
driver taps.

That is the whole design. There is no second password-minting path to keep in
sync with the first, and no admin-chosen password anywhere in the system.

Three things about it are load-bearing:

- **It is one database write, not two.** `revokePasswordWithLinkToken` clears
  both password columns and writes the token in a single `update`. Doing it as
  `setPassword` + `setTelegramLinkToken` is shorter and strands the driver in
  either order: clear-then-arm leaves them locked out with no link if the second
  write fails, and arm-then-clear lets them tap in the gap — which consumes the
  token, mints nothing (they still own their password at that instant) and then
  the clear lands on a row with no live link. The second is worse, because the
  admin saw a success. `backend/test/admin-reset-password.spec.ts` asserts the
  single write for exactly this reason.
- **The old password dies immediately, not when the driver taps.** So there is a
  window where the driver cannot log in, and the panel's confirm says so. That
  window is the point: the other reason to press this is that the current
  password has been seen by someone who should not have it, and a reset that
  left it working until the driver got round to it would not answer that.
- **It never messages an already-linked chat, even though it could.**
  Messaging the chat already on file would save the admin a step. It is not
  done: a driver who lost their Telegram account is the case where a reset is most
  needed and where a stored `telegramChatId` is most likely to now belong to
  someone else. A link the admin passes over a channel they chose can go to the
  phone number on the registration instead. `telegramChatId` itself is left
  alone, so contact notices keep working while the driver is between passwords.

`AdminTowTruckSummary.hasPassword` exists for this button — it is what lets the
panel say whether there is anything to revoke, and it is why the button is
hidden for a driver who has none (the honest action there is
«Ուղարկել Telegram link», which already does the arming half under a name that
describes it).

### Migration path for drivers approved before passwords existed

No backfill and no shared transitional secret — every pre-existing row has
`passwordHash` NULL, which correctly means "cannot log in yet". Two
populations, two different amounts of friction:

There was once a bulk «Ուղարկել գաղտնաբառեր» picker in `/admin` that handed a
temporary password over Telegram to every already-linked driver who had none.
It was a one-time migration tool, the migration is done, and it has been
removed — endpoint, service, DTO and repository query included. Do not bring it
back as a standing feature: it was the one action on the panel whose effect
left the system, and staging's database is a copy of production's, real chat
ids and all.

The remaining path is the ordinary one, and it covers both populations: the
admin re-issues the driver's link from `/admin` («Ուղարկել Telegram link»),
sends it out-of-band, and the password arrives the moment the driver taps it,
same as `Step 0` below. `TelegramWebhookController.handleStart` mints it. For a
driver who already has a password, «Զրոյացնել գաղտնաբառը» is the way back in —
see "Resetting a driver's password" above.

### Changing a password

`PATCH /api/v1/my/tow-truck/password` (`ChangePasswordDto`, verified in
`DriverAuthService.changePassword`) — on the driver's own controller, not on
`/driver-auth`, so the truck comes from the JWT and there is no id in the body.
Requires `currentPassword` even when the current one is the temporary one: the
driver is reading it off Telegram at that moment anyway, and skipping the check
for that case would let a stolen token take over the account outright.

Wrong current password answers **400, not 401** — deliberately. `apiFetch`
treats any 401 on a `/my/*` path as an expired session and logs the driver out
(see "Any 401 auto-logs out" below), so a 401 here would throw someone back to
the login page for a typo, with no message surviving the redirect.

There is **no self-service reset**. The only channel we could send one through
is Telegram, and a Telegram link does not prove identity — so a forgotten
password is an admin's job (see "The admin reset" above), and `/login` says so.

Changing a password does not invalidate any session, including the caller's:
there are no refresh tokens and no session table to revoke against (see "Things
that are NOT implemented"), so a logout here would sign the driver out of the
tab they are standing in while changing nothing about a token someone else might
hold.

### What Telegram is still for

Contact notices (`DriverNotificationService`, see `docs/analytics.md`) and the
one-time password handover. It is **no longer in the path of every login**,
which removes two real problems the OTP flow had:

- `telegramChatId` is `@unique`, so one Telegram account could hold the keys to
  exactly one driver profile. A driver with two trucks could only ever log into
  one of them.
- Contact notices have no opt-out, so a driver who found them noisy and muted or
  blocked the bot **lost the ability to log in**, with nothing on screen to
  explain why. Muting the bot now costs notices, not access.

### Step 0 (once, at approval time): linking Telegram

Telegram's Bot API gives no way to message a user who hasn't first messaged
the bot. So a driver's `telegramChatId` starts `null` and can only be
populated by the driver tapping a one-time deep link
(`t.me/<bot>?start=<token>`).

- `AdminService.generateTelegramLink(towTruckId)` creates a random 48-hex-char
  token, stores it + a 7-day expiry on the `TowTruck` row
  (`telegramLinkToken`, `telegramLinkTokenExpiresAt`), returns the `t.me` URL.
  Called automatically right after approving a registration, and again
  on-demand from `/admin`'s "resend / change Telegram" button
  (`POST /admin/tow-trucks/:id/telegram-link` — same function both times,
  it always overwrites whatever token/chat was there before).
- Admin copies that link and sends it to the driver out-of-band (Telegram/
  WhatsApp/SMS to the phone number given at registration). **The link itself
  is the entire security boundary** — Telegram gives no way to verify the
  tapping account matches any identity claimed at registration, so possession
  of the link is what "authorizes" the link. See `docs/local-development.md`
  for why this also means the link only works against whichever backend the
  bot's webhook currently points to.
- Driver taps it → Telegram sends `/start <token>` to
  `POST /api/v1/telegram/webhook` (`TelegramWebhookController.handleStart`) →
  looks up the `TowTruck` by token (must match AND not be expired) → if found,
  `TowTrucksRepository.linkTelegramChat()` sets `telegramChatId` and clears
  the token fields (one-time use). This **unconditionally overwrites**
  whatever `telegramChatId` was already on the row — which is exactly how
  "change Telegram account" works: generate a fresh link, have the driver tap
  it with the new account, old one is silently replaced with no separate
  unlink step.
- Webhook auth: Telegram echoes back a secret token
  (`TELEGRAM_WEBHOOK_SECRET`) in the `X-Telegram-Bot-Api-Secret-Token` header
  on every call, set once via `setWebhook`'s `secret_token` param (see
  `docs/deployment.md`). Compared with `timingSafeEqual`, not `!==`.

### Session rules that apply to both auth systems

- `MyTowTruckService` re-checks `isActive` on **every** call, not just at
  login — a 30-day token from a driver who gets deactivated mid-lifetime
  stops working immediately, it doesn't just "eventually" get invalidated.
- **Any 401 auto-logs out**, for both sessions. `apiFetch`
  (`frontend/repositories/apiClient.ts`) is the single chokepoint every
  repository calls through, so it's the one place watching for a 401 rather
  than each page catching it separately: a 401 on a `/my/*` path clears
  `driverAuth` and redirects to `/login`; a 401 on `/admin/*` clears
  `adminAuth` and redirects to `/admin` (the login form and the panel are the
  same route, gated on `adminAuth.isLoggedIn`). The path prefix is what tells
  the two sessions apart — `apiFetch` has no other way to know which store
  issued a given call. This deliberately does not fire for the login calls
  themselves (`/admin-auth/*`, `/driver-auth/*`) — a wrong password/code there
  is a normal 401 with its own message, not an expired session.

### The driver bot carries the password handover AND marketing notices

The same bot that hands a newly linked driver their password also sends the
"someone just took your number" contact notices (`DriverNotificationService`,
see `docs/analytics.md`), and those notices have **no opt-out** — every linked
driver receives them.

This used to be a login outage waiting to happen: while the bot carried the OTP
codes, a driver who found the notices noisy and muted or blocked it lost the
ability to log in at all, with nothing on screen to explain why. Password login
removed that failure mode — a blocked bot now costs notices, not access.

What is left is narrower but still real:

- **A driver who blocks the bot before tapping their link cannot be given a
  password.** `sendMessage` fails, the account keeps `passwordHash` NULL, and
  from the driver's side "I can't log in" looks identical to a wrong password.
  When triaging that, check the chat before touching the login path.
- **Anything new added to this bot raises the pressure to silence it.** The
  link-confirmation message (`TelegramWebhookController.handleStart`) names both
  kinds of message and asks explicitly not to block the bot; a third message
  type should come with a real justification, or with the opt-out this one
  deliberately doesn't have. The admin broadcast below is exactly that third
  type — see it for the justification.

### The admin broadcast — the third message type, and its justification

`POST /admin/tow-trucks/broadcast-message`
(`AdminService.broadcastMessage`), the panel's «Ուղարկել հաղորդագրություն»
button. One admin-authored message, sent verbatim, to the drivers an admin
explicitly ticks in a picker:

- **Recipients: active, Telegram-linked, and named — never "everyone".**
  `TowTrucksRepository.findActiveWithTelegramLinked()` is the candidate pool;
  `BroadcastMessageDto.towTruckIds` is a filter over it, never a source of
  truth on its own, so a stale or tampered id is skipped rather than
  messaged. There is no "omit the list to mean everyone" shorthand on the
  API — staging's database is a copy of production's, real chat ids and all,
  so naming recipients makes the blast radius a decision, not a default.
- **Active only, not "ever approved".** A broadcast is a message about the
  platform sent to someone right now, and a deactivated driver is not
  currently using it. Reactivating a truck does not retroactively deliver
  messages sent while it was inactive.
- **The justification the warning above asks for.** This is not automatic
  and not frequent — it fires once per admin action, gated behind a
  confirm() naming the exact recipient count. Contact notices fire on their own, every time a visitor takes an
  action, with no human deciding per-message whether it's worth the
  pressure on the channel; this one has a human deciding every single time.
  That is the difference between a message type needing an opt-out and one
  that doesn't.
- **No button on the message**, unlike every other message this bot sends
  (login, link confirmation, password handover) — those each exist to make
  one specific action easy, and admin-authored text has no single action to
  attach one to.

### Expiry notices — the fourth message type

`ExpiryNoticesService` (`backend/src/expiry-notices/`, 2026-12-22) tells a driver
that what he PAID for is running out: his subscription, or either placement
(`HOME` / `AREA`). 7 and 3 days before, and on the last day.

- **The justification the warning above asks for**: at most three messages per
  paid term, each about his own money, and the thing he loses otherwise is
  the reason he paid.
- **The text differs by how he works.** On commission: he keeps getting jobs for
  a percentage only, his number is hidden and direct calls stop (not said while
  «Վարորդների համարները կայքում» shows everyone's). By payment only: his page
  leaves the site. The rules and wording are pure functions in
  `expiry-notice.rules.ts`.
- **Admins get every one of them**, in one message per run, with who was reached
  and who has to be phoned (no Telegram linked, or the send failed).
- **Days are counted from 10:00 Armenia time, not midnight**, so the last notice
  always comes before the end: a period ending at 02:00 is announced the
  morning before.
- **Once each.** The job runs hourly from 10:00 to 20:00 so a restart cannot lose
  a day; `ExpiryNotice`'s unique key (driver, product, end date, days before) is
  what stops a repeat. A renewal moves the end date, so it starts a fresh set.
- **Not sent**: to a deactivated driver, for a placement an admin gave for free,
  or within 12 hours of buying a placement.
- **Staging** is held by the same `TELEGRAM_OUTBOUND_ALLOWED_CHAT_IDS`; a skipped
  send reads as sent there.

### The Telegram bot's webhook is singular — this bites people

A Telegram bot has exactly one webhook URL, registered globally via
`setWebhook`. In this project it's normally pointed at
`https://api.evakuators.am/api/v1/telegram/webhook`. If you generate a
Telegram link from a **local** admin panel while the webhook still points at
**production**, the driver's `/start` tap goes to production, which looks the
token up in the production database and won't find it (it only exists
locally) → "link is invalid or expired," even though the link was just
generated correctly. This is not a token bug — see
`docs/local-development.md` for the actual fix (a second test bot + tunnel).

### The redirects are route middleware, and have to be

`/dashboard` requires a session; `/login` sends an already-signed-in driver
past it. Both live in `frontend/middleware/driver-auth.ts` and
`driver-guest.ts`, declared with `definePageMeta({ middleware: … })`.

They used to be two lines at the top of each page's `<script setup>`:
`if (!isLoggedIn) await navigateTo('/login')`. That is not a supported place to
redirect from, and it fails **silently** — which is exactly how it presented:
a driver signed in, the session was stored, and nothing happened. The form
stayed on screen until the page was reloaded by hand, at which point the same
guard worked and they landed on the dashboard.

The mechanism is in `navigateTo` itself
(`nuxt/dist/app/composables/router.js`):

```js
if (import.meta.client && !isExternal && isProcessingMiddleware()) {
  return to          // ← returns the target route. Does not navigate.
}
```

That branch is the middleware protocol — middleware `return`s a route and the
router performs the redirect. `_processingMiddleware` is set in the router's
`beforeEach` and deleted in its `afterEach`, so whether a `navigateTo` called
from a page's `setup()` actually navigates depends on which side of that window
the setup happens to run in. A top-level `await` also makes the page an async
component, so its setup resolves inside `<Suspense>` — timing a page has no
business reasoning about. Land on the wrong side and the call is a no-op with
no error and no navigation.

Three rules that follow, all asserted by `frontend/tests/authRedirects.spec.ts`
(including a check that the old `setup()` shape has not regrown):

- **`return navigateTo(...)` inside middleware, never `await`** — awaiting it
  hits the same branch and throws the returned route away.
- **Neither middleware decides anything on the server.** The session is in
  `localStorage`, so the server cannot know; guessing would bounce every
  signed-in driver to `/login` on a hard refresh. Both return early under
  `import.meta.server` and let the client's run decide. Both pages are
  `noindex`, so nothing is leaked by rendering first.
- **`{ replace: true }` on sign-in and sign-out.** Otherwise Back returns to a
  page whose own guard immediately redirects forward again, which reads as the
  button being broken.

The login handler also keeps `navigateTo` **outside** the credential
`try/catch`: a redirect failure reported as «Մուտք գործել չհաջողվեց» would tell
a driver whose session was in fact created that their password was wrong.

`handleExpiredSession` in `repositories/apiClient.ts` calls `navigateTo` too,
but from a fetch error handler rather than from routing, so it is not on that
boundary.

## Security response headers

Two independent sets, because the two apps are deployed independently:

- **Backend** — Helmet, in `backend/src/main.ts`. This was always in place.
- **Frontend** — `nuxt-security`, configured in `frontend/nuxt.config.ts`. This
  was **missing entirely** until it was added: `evakuators.am` sent no HSTS, no
  CSP, no frame options, nothing, while `api.evakuators.am` sent a full set. The
  asymmetry made it look like a misconfigured nginx block; it wasn't, the
  frontend simply had nothing configured anywhere.

**Why the frontend's live in the app and not in nginx.** `add_header` does not
inherit into a `location` block that declares its own, so a header set at server
level silently vanishes from `/_nuxt/` and `/admin`. And the server's nginx
config has already drifted from the repo's example once — the port-80 redirect
block was absent in production for months (see `docs/deployment.md` § nginx).
Configured in `nuxt.config.ts`, the headers ship with the app, cover every
route, and are reviewed in the same diff as the code they protect.

### The CSP is nonce-based, and that is the whole point

Every page carries one executable inline script — Nuxt's
`window.__NUXT__.config`. Blocking it breaks the app, so something must allow
it. `'unsafe-inline'` would allow it **and** anything an attacker injects, which
is exactly the class of attack CSP exists to stop. Instead each response gets a
fresh nonce, and only the script we emitted carries it.

`'strict-dynamic'` is what keeps Google Analytics working: `nuxt-gtag` injects
its loader at runtime from a nonced script, and under `strict-dynamic` a trusted
script's children inherit that trust. The bare hosts in `script-src` are there
only for older browsers, which ignore `strict-dynamic` and fall back to the
allowlist.

### `connect-src` is resolved at runtime, and must stay that way

The API hostname differs per environment — `api.evakuators.am` on production,
`staging-api.evakuators.am` on staging, `localhost:4002` locally — while all
three run **the same build artifact**. It was originally hardcoded to
production's hostname, which meant staging's own policy refused every request
staging made: the pages rendered and then stayed empty.

It is now appended at boot by `server/plugins/csp-api-origin.ts`, from
`runtimeConfig.public.apiBaseUrl`, through nuxt-security's own
`nuxt-security:routeRules` hook — so the header is *generated* correctly rather
than string-patched afterwards.

**Do not "simplify" this by reading `process.env.NUXT_PUBLIC_API_BASE_URL` in
`nuxt.config.ts`.** That file is evaluated during `npm run build`, and the
variable is not set then; PM2 supplies it when the process starts (see
`ecosystem.config.js`). A build-time read yields an empty origin in every
environment and looks like it worked. `frontend/tests/cspApiOrigin.spec.ts`
asserts both deployed environments resolve to their own origin, and that no API
hostname reappears in the static policy.

### The Google hosts are three separate decisions, not one

Analytics and remarketing do not share a domain, and the remarketing half does
not share a domain with itself. Each entry below had to be added on its own,
and each was added *after* a browser refused a call:

| Host | Carries | Why no other entry covers it |
| --- | --- | --- |
| `www.google-analytics.com`, `*.google-analytics.com` | GA measurement | — |
| `analytics.google.com` **and** `*.analytics.google.com` | GA measurement, incl. regional endpoints | A CSP wildcard must match at least one label, so the wildcard alone does **not** cover the apex — `/g/collect` was refused while the policy read as if GA were fully allowed |
| `www.google.com`, `www.google.am` | Ads remarketing beacons | Google issues these from the visitor's own country domain, which for this site's traffic is almost always `.am` |
| `ad.doubleclick.net` | GA4 Google Signals (`/ccm/s/collect`) | Shares no suffix with anything above |

Two rules for the whole group:

- **Each host belongs in `connect-src` *and* `img-src`.** Remarketing delivers
  some beacons as `fetch` and others as image requests; listing a host in one
  directive blocks half its calls, which is how this was first reported.
- **Exact hosts, never `*.doubleclick.net`.** The wildcard would admit every
  ad-serving subdomain Google operates in order to unblock a single beacon. If
  Google moves it, add the new host — do not widen this one.

Worth knowing when triaging: a refused *remarketing* call is cosmetic. The
numbers in GA come from `google-analytics.com`, so a blocked beacon costs the
audience/remarketing feature and produces two console errors, and nothing else.

### Credential fields carry an `autocomplete` token

`AppInput` takes an optional `autocomplete` prop, typed to a union of real HTML
tokens — a misspelled token is ignored by every browser rather than rejected,
so `string` would have let the fix silently undo itself.

It is `undefined` by default, which renders no attribute: most fields here (a
plate number, a price, a capacity) match no autofill category, and guessing one
invites the browser to fill nonsense. Every field in a credential exchange sets
one explicitly:

| Form | Field | Token |
| --- | --- | --- |
| `/admin` login | Email | `username` |
| `/admin` login | Password | `current-password` |
| `/admin` second factor | 6-digit code | `one-time-code` |
| `/login` (driver) | Phone number | `username` |
| `/login` (driver) | Password | `current-password` |
| `ChangePasswordForm` | Current/temporary password | `current-password` |
| `ChangePasswordForm` | New password ×2 | `new-password` |

`username` rather than `email`/`tel` on the two identifier fields is deliberate:
the token names the field's **role in the credential pair**, which is what lets
a password manager store and re-offer the two together. `email` would file the
value as contact details instead.

The change-password form is the one where this is load-bearing rather than
polish. With all three fields marked alike, a password manager cannot tell which
entry it is filling and which it is updating, and typically fills all three with
the saved password — the driver then gets a validation error about repeating a
password they never typed. `frontend/tests/credentialAutocomplete.spec.ts`
guards every row of the table above.

Three values are deliberately *looser* than the module's defaults, and undoing
them will break the site:

| Setting | Why not the default |
| --- | --- |
| `crossOriginEmbedderPolicy: 'unsafe-none'` | The default `require-corp` refuses any cross-origin resource that doesn't send CORP. Staging loads production's photos from `https://evakuators.am/media/` cross-origin, so **every photo there** would disappear. Nothing here needs cross-origin isolation. |
| `crossOriginResourcePolicy: 'cross-origin'` | Same reason — the photos are public and embedded across origins on purpose. |
| `style-src: 'unsafe-inline'` | Vue writes inline `style` attributes for transitions and dynamic values. An injected style cannot execute, so this is not the risk the script-side `'unsafe-inline'` would have been. |

`img-src` includes `blob:` for a non-obvious reason: the registration and
dashboard forms preview a chosen photo via `URL.createObjectURL` **before** it is
uploaded. Drop it and a driver picks a file and sees a broken image.

`permissionsPolicy` disables everything except `geolocation`, which `/evakuator`
needs (see `docs/nearest-search.md`). Turning it off here would break the nearest
search the moment `NEAREST_SEARCH_ENABLED` is switched on, and would look like a
browser permissions bug rather than a header.

### What is deliberately switched off

`nuxt-security` also ships a rate limiter, an XSS request validator, a CORS
handler and a request size limiter, all **on by default**. All four are disabled.
Those concerns belong to the backend, which already implements them against the
real threat model — per-IP throttling with an SSR exemption and stricter limits
on the endpoints guarding a password (see Throttling below), DTO validation with
`forbidNonWhitelisted`, and `CORS_ORIGIN`. Leaving them on would mean two
systems enforcing different limits on the same request, with the frontend's copy
having no idea what a driver JWT is.

### Two things to know before touching this

- **HSTS is set with `includeSubDomains` and a one-year max-age.** Once a browser
  has seen it, that browser refuses plain HTTP for `evakuators.am` *and every
  subdomain* until it expires. `api`, `staging` and `staging-api` all serve HTTPS
  today, which is what makes it safe. Adding a subdomain that doesn't would make
  it unreachable, not merely insecure. `preload` is deliberately **off** —
  getting removed from the browser-baked preload list takes months.
- **`nuxt-security` 2.5.1 requires Node ≥ 20**, and 2.6.0 requires Node ≥ 24.
  Check `node -v` on the VPS before deploying an upgrade; the pinned 2.5.1 is the
  newest release that runs on the production Node.

## Privacy consent

Every driver must consent to the processing and publication of their personal
data before their profile exists (new drivers) or before they can manage it
again (the ~100 who were published before consent was asked for). The record
lives in `DriverPrivacyConsent` — an append-only history, not a boolean.

### The canonical text is the backend's, and so is the hash

`backend/src/privacy-consent/privacy-consent.text.ts` holds the wording,
`PRIVACY_POLICY_VERSION`, and a SHA-256 of both together. Every consent row
stores that hash, which is what lets a 2026 consent still be checked against the
2026 wording years after the file has moved on.

**No consent DTO carries a hash, and none ever should.** A hash supplied by the
caller proves only that the caller can run SHA-256; it says nothing about what
was on their screen, and storing it would be recording an attestation to text
nobody was shown — worse than recording nothing, because it looks like evidence.
The version IS taken from the client, precisely so it can be *checked*: a tab
open across a policy change is told to reload rather than consenting on behalf of
a document it never displayed.

The frontend keeps a mirror of the text so the dialog can render without a
round-trip. That pair is a manual sync point — see CLAUDE.md, and
`backend/test/privacy-consent-sync.spec.ts`, which fails on drift.

### Re-consent is a version bump and nothing else

`hasCurrentConsent` matches `policyVersion` literally, so changing the constant
to `'1.2'` makes every stored `'1.1'` stop counting. No migration, no backfill,
nothing deleted — the old rows remain true statements about what somebody agreed
to on the day they agreed to it. Bump it in **both** files together.

### Nobody was backfilled

The migration creates an empty table and touches no existing driver. Inventing
an `acceptedAt` for someone who never saw the dialog would fabricate the exact
evidence this table exists to hold honestly, and would silently satisfy the check
meant to put the dialog in front of them. `requiresPrivacyConsent` is simply "no
live row at the current version", which is true of all of them until each one
actually ticks the box. Asserted in `test/migrations.pglite.spec.ts`, which
checks the migration file contains no `INSERT` or `UPDATE` at all.

### Ownership is structural, not a check

Every consent route lives under `/my/tow-truck/privacy-consent` and takes the
truck id from the JWT. There is **no id anywhere in any consent payload**, so a
request to change another driver's consent cannot be expressed — as opposed to
being rejected by a guard that a future code path might forget.

### What is stored, and what is deliberately not

- `ipHash` is **HMAC**-SHA256 with a server-side secret, never the address. It
  deviates from `AnalyticsVisitorKeyService`'s `sha256(value + pepper)` on
  purpose: IPv4 is 2^32 values, small enough to enumerate exhaustively against
  an unkeyed digest if both the table and the pepper leaked. A visitor id is a
  122-bit random UUID with no such space to search.
- `userAgent` is truncated to 512 characters — it is a client-controlled string,
  and an unbounded column in an audit table is an invitation.
- A missing IP is stored as `NULL` ("not captured"), never as a hash of the empty
  string, which would give every uncaptured request one shared, real-looking
  value.
- **Application logs record the fact of a consent and nothing about its
  content** — truck id and version only. No text, no hash, no IP, no
  User-Agent. A log line is the least access-controlled artifact the system
  produces; the consent record's whole point is living somewhere with a
  retention policy.

### Withdrawal marks, never deletes

`revokedAt` is set; the row stays. Deleting the acceptance would destroy the
record of the period during which publication *was* consented to, which is the
fact the table exists to be able to show. A withdrawn row stops satisfying the
live-consent query, so the driver is asked again exactly as if they had never
consented — the honest consequence, not a punishment.

### Known limits

- **The dashboard block is a UI gate, not an authorisation boundary** — the same
  caveat, and the same reasoning, as `mustChangePassword` below. A token held by
  a driver who has not consented is still accepted by every `/my/*` route. Making
  it a real boundary means gating `DriverJwtGuard` on the consent status and
  exempting the consent routes themselves.
- Consent is not required to *read* a public profile that is already published;
  it gates the driver's own management of it. Un-publishing on withdrawal is a
  manual admin action today.

## Throttling

Global default (`ThrottlerModule.forRoot`, `app.module.ts`): 60 requests /
60 seconds per IP. Endpoints prone to abuse override with a stricter
`@Throttle()` decorator directly on the controller method — check the
specific controller (`images`, `registration`, `reviews`, `driver-auth`,
`my-tow-truck`, `analytics`) rather than assuming the global limit is what
applies; grep for `@Throttle` to see current overrides.

Two of those guard a password rather than a resource — `POST
/driver-auth/login` and `PATCH /my/tow-truck/password`, both 10/min — and for
them the request itself is the guess, so the limit is the only thing standing
between the endpoint and an online dictionary attack. See the driver-auth
section above for why there is no per-account lockout to go with it.

**"Per IP" depends entirely on `app.set('trust proxy', 1)` in `main.ts` — do not
remove it.** `ThrottlerGuard` keys its buckets on `req.ip`, and behind nginx
Express reports `127.0.0.1` for everyone unless it is told to trust
`X-Forwarded-For`. Before that line existed, every limit in the app was one
global cap shared by the whole internet: five failed logins from one client
returned 429 to the next login attempt from a different IP, which made a
one-line denial of service against login/registration/upload/tracking possible.
Verified both directions — a forged `X-Forwarded-For` does not move the bucket
(nginx appends the real address to the right of the chain, and `1` means "trust
one hop"), and two genuinely different clients get separate buckets. See
`docs/deployment.md` § "Why the API binds loopback".

Also note `HOST` now defaults to `127.0.0.1`: with the API previously listening
on `*:4002`, a client could skip nginx entirely and hit the app with no
`X-Forwarded-For` at all.

### SSR is exempt — `SsrAwareThrottlerGuard`

The global guard is `SsrAwareThrottlerGuard`
(`backend/src/common/ssr-aware-throttler.guard.ts`), not the stock
`ThrottlerGuard`: it skips throttling entirely when `req.ip` is loopback.

This is not a loosening for convenience, it fixes a self-inflicted outage.
Server-side rendering fetches are made by the **Nuxt process**, not by the
visitor, so they all reach the backend from one address and shared a single
60/min bucket. A page render costs 2-3 API calls, so the site began returning
429 to its own renderer at roughly 20-30 page views per minute — site-wide,
regardless of how many distinct visitors were browsing.

Matching on loopback is safe precisely because of the two rules above: the API
binds `127.0.0.1`, so only a process on the same machine can present a loopback
peer address, and public traffic always comes through nginx, where
`trust proxy 1` resolves `req.ip` to the real client and ignores a forged
`X-Forwarded-For: 127.0.0.1`.

For this to apply, the frontend must call the backend over loopback during SSR —
that is what `NUXT_INTERNAL_API_BASE_URL` (`ecosystem.config.js`) is for. Going
out through the public hostname would present the server's *public* address,
which is not loopback, and put every rendered page back in the shared bucket.
Browser-originated requests are unaffected and still throttled per client IP.

## Things that are NOT implemented (don't assume otherwise)

- No refresh tokens for either auth system — both are long-lived JWTs
  (24h admin, 30d driver) with no rotation/refresh endpoint. Logout is purely
  client-side (`localStorage.removeItem`).
- No rate limiting keyed on anything other than client IP, and no per-account
  lockout anywhere — deliberately for drivers, whose lookup key is a public
  phone number (see the driver-auth section). The IP is resolved from
  `X-Forwarded-For` — see the Throttling section.
- No password reset a driver can perform themselves, and no password expiry. An
  **admin** can reset one (see "The admin reset"), which puts the row back to
  "no password" and hands over a fresh link; the driver has no equivalent.
  `mustChangePassword` forces exactly one change, at first login, and is never
  set again except by a Telegram re-link on an account that still holds a
  generated password.
- **The forced password change is enforced in the UI only.** The dashboard
  refuses to render anything else while `mustChangePassword` is set, but the
  API does not: a token issued to a driver still holding a generated password
  is accepted by every `/my/*` route. It is a nudge to retire a credential that
  travelled through Telegram in plaintext, not an authorisation boundary. Making
  it one means gating `DriverJwtGuard` on the flag and exempting the
  change-password route — worth doing if the generated password ever gets a
  longer life than "until first login".
- Changing a password does not invalidate sessions — there is nothing to
  invalidate against. A driver who believes their token was stolen cannot
  currently do anything about it; that needs session invalidation as a feature.
- Throttle counters live in memory, so they reset on every deploy/restart and
  would not be shared if the app were ever run as more than one PM2 instance
  (that needs a Redis storage adapter).
- No verification that the Telegram account tapping a link matches the
  `telegram` username entered at registration — see the linking section
  above, this is by design, not an oversight.
