# Pages & routes

File-based routing (Nuxt 3) — path = file path under `frontend/pages/`.
"Data source" below means: does this page work in mock mode (no backend),
and what auth (if any) gates it.

| Route | File | Purpose | Data source | Auth |
| --- | --- | --- | --- | --- |
| `/` | `pages/index.vue` | Homepage — hero (nearest + call us + text search), area cards (Yerevan + every marz, each listing all its towns/districts as links, ordered by list length), specialist-vehicle links, FAQ, SEO text | Mock or API | Public |
| `/regions` | `pages/regions/index.vue` | List of Armenia's 10 marzes + Yerevan entry | Static geography + truck counts | Public |
| `/regions/[region]` | `pages/regions/[region]/index.vue` | Cities within one marz | Static geography + truck counts | Public |
| `/regions/[region]/[city]` | `pages/regions/[region]/[city].vue` | Tow trucks serving one city | Mock or API | Public |
| `/yerevan` | `pages/yerevan/index.vue` | The 12 Yerevan districts (Yerevan is a pseudo-region — its "cities" are districts) | Static geography + truck counts | Public |
| `/yerevan/[district]` | `pages/yerevan/[district].vue` | Tow trucks serving one district | Mock or API | Public |
| `/tow-trucks/[slug]` | `pages/tow-trucks/[slug].vue` | Single tow truck profile — gallery (click-to-open lightbox with swipe/arrow-key navigation between photos, see `TowTruckGallery.vue`), pricing, service areas, reviews (list + submission form), similar trucks, JSON-LD business schema. Also the only page that records analytics: a `PAGE_VIEW` in `onMounted` and contact clicks via `usePhoneActions` (see `docs/analytics.md`) | Mock or API; 404s (fatal `createError`) if slug not found | Public |
| `/evakuator` | `pages/evakuator.vue` | "Գտնել մոտակա էվակուատորները" — one-shot browser geolocation, then the nearest drivers with a road distance and a driving estimate. **Nothing happens until the button is pressed**: no geolocation on mount, no SSR fetch, no `useAsyncData`, because a permission prompt that appears because a page loaded is one the visitor did not ask for. Results render through the ordinary `TowTruckCard`, so the call button and its analytics are unchanged. The search is gated by `NEAREST_SEARCH_ENABLED` (`constants/features.ts`), currently off — the button then reports that the feature is being worked on and never prompts for a position. The nav link, the CTA banners and the sitemap entry deliberately stay up regardless: they are how visitors learn it is coming, so the page reads as an announcement rather than an error. See `docs/nearest-search.md` | Real API only (mock mode says so instead of prompting) | Public |
| `/manipulator/[geo]` | `pages/manipulator/[geo].vue` | One marz or Yerevan — «Մանիպուլյատորով էվակուատոր Կոտայքի մարզում». Same component as the parent, `noindex` while it has no drivers, 404 for an unknown area — see § "The area pages" | Mock or API | Public |
| `/tsanr-tehnika/[geo]` | `pages/tsanr-tehnika/[geo].vue` | The heavy-duty half of the same eleven areas | Mock or API | Public |
| `/manipulator` | `pages/manipulator/index.vue` | Every «Մանիպուլյատորով էվակուատոր» in the country — heading, cards, "show more", and deliberately nothing else. Both vehicle-type pages are thin files rendering `VehicleTypeListing` from a `VEHICLE_TYPE_PAGES` entry — see § "Vehicle-type landing pages" | Mock or API | Public |
| `/tsanr-tehnika` | `pages/tsanr-tehnika.vue` | Every «Ծանր տեխնիկայի էվակուատոր» in the country, same shape | Mock or API | Public |
| `/gner` | `pages/gner.vue` | Tow truck price guide: typical ranges, examples, what to ask and an FAQ. The figures are a dated snapshot in `constants/priceGuide.ts`, the copy is in `utils/priceGuideContent.ts` | Static | Public |
| `/free-routes` | `pages/free-routes/index.vue` | Public "Ազատ երթուղիներ" listing | Mock or API; only `ACTIVE` routes | Public |
| `/register` | `pages/register.vue` | Driver registration form. Every question lives in `RegistrationFormFields.vue`, shared verbatim with the admin review page — only the photo upload and the thank-you dialog are page-local. Sections: identity, vehicle, capacity range, services by category, **base parking coordinates**, pricing, image upload). The coordinates section is its own fieldset rather than part of "Տարածքներ" — service areas are where a driver is willing to *go*, the coordinates are where they *are*, and the two answers get confused under one heading. It is also the only **optional** section: copying a coordinate out of Google Maps on a phone is the step most likely to end a registration, and the value is editable from the dashboard the moment the driver is approved. A typed value must still parse; an empty box submits | Submits to `registrationRepository` (needs a real backend to actually persist — meaningless in pure mock mode beyond UI preview) | Public |
| `/login` | `pages/login.vue` | Driver login — phone + password in one form → JWT. No self-service reset, deliberately (the only channel is Telegram, which proves possession of a link rather than identity — see `docs/auth-and-security.md`), so the footnote points a locked-out driver at an admin instead. Redirects to `/dashboard` if already logged in (`driver-guest` route middleware, client-only) | Real API only (mock mode has no accounts) | Public (self-redirects once authenticated) |
| `/dashboard` | `pages/dashboard.vue` | Driver's own analytics (`AnalyticsDashboard scope="driver"`) + **full** own-profile editor — it mirrors the registration form field-for-field (name, company, contacts, vehicle facts, equipment, capacity band, platform dimensions, base location, service areas via the shared `ServiceAreaPicker`, description, services, hours, pricing, photos), with `slug` and the main `phone` shown read-only — plus a **Տեղադիրք** block (base parking coordinates, edited in a dialog that saves through its own `PATCH /my/tow-truck/coordinates` — deliberately outside the profile form, so fixing a price never resubmits the coordinates and an invalid coordinate never blocks an unrelated save) and `FreeRoutesManager` for the driver's own routes, plus a collapsed **Գաղտնաբառ** section (`ChangePasswordForm`). When the session carries `mustChangePassword`, that same form is rendered **instead of** the whole dashboard rather than over it — a driver still holding the generated password has exactly one thing to do here, and a blocking screen has nothing behind it to tab into and no dialog to dismiss | Real API only | Driver JWT — redirects to `/login` if not authenticated (`driver-auth` route middleware, client-only) |
| `/admin` | `pages/admin/index.vue` | Internal moderation panel — registration requests (each card links to its own review page — the panel itself no longer approves or rejects), pending reviews (approve/reject), tow truck list (activate/deactivate/delete, Telegram link management, base parking coordinates via the same `CoordinatesDialog` the driver gets — with the Google Maps steps switched off — expandable per-truck analytics via the same `AnalyticsDashboard` component with `scope="admin"`). The "Էվակուատորներ" section header shows the total/active/inactive counts from `GET /admin/tow-trucks/count`, refetched after any action that changes them (approve, delete, activate/deactivate) — independent of the paginated list itself, see `docs/api-reference.md` — and an "Ուղարկել հաղորդագրություն" button opening a picker of the active, Telegram-linked drivers — checkboxes, nothing pre-ticked, sends only to the ticked ones (see `docs/auth-and-security.md` § "The admin broadcast" for why the selection is the safety mechanism rather than a convenience) | Real API only | Admin JWT; `noindex`, not linked from public nav, excluded from sitemap |
| `/admin/registrations/:id` | `pages/admin/registrations/[id].vue` | Reviewing one request. The registration form, pre-filled from what the driver sent and fully editable, plus the three answers registration cannot contain (latin slug, the base, a description) — approving submits the form, so what the moderator sees is what gets published. Photos are shown read-only. Nothing is stored until approval; leaving the page discards the edits. The form itself is `RegistrationFormFields.vue`, the same component `/register` renders — see `docs/api-reference.md` § "Reviewing a registration" | Real API only | Admin JWT; `noindex`, not linked from public nav, excluded from sitemap |
| `/admin/drivers` | `pages/admin/drivers.vue` | Every active driver as a short card with a call button and the real contacts, filtered by marz/city/district/corridor (by coverage, like the public listings), vehicle type, «number visible/hidden», 24/7 and «Մեր վարորդ». «Ուղղորդել» records a referral (route, source, optional amount; the page's place filter, if any, is filed as its place) and the card shows any unpaid commission; «Կառավարել» opens the full card on `/admin?search=<phone>` | Real API only | Admin JWT; `noindex` |
| `/admin/referrals` | `pages/admin/referrals.vue` | Every referral with its source, amount and commission: fill in an amount, mark a commission paid, see the unpaid total | Real API only | Admin JWT; `noindex` |
| `/admin/dispatch` | `pages/admin/dispatch.vue` | The dispatcher's screen — a place (or a coordinate) in, a driver to ring out. Two search modes behind one toggle: **by place**, where picking a suggestion IS the search (no submit button — the extra tap is real in a twenty-second budget) and results come back grouped by tier with recent places as one-tap chips; and **by coordinates**, where the pasted pair goes through the same `CoordinatesInput` the registration form uses (guidance off, as in the admin correction dialog, so the Google Maps link-out is there without the driver-facing steps) and results come back as a flat nearest-first list with a straight-line distance. «Ուղղորդված է» records a referral and asks first — the one irreversible thing on the screen — and is place-mode only; see `docs/api-reference.md` § "The dispatch screen". Designed for a phone held one-handed at night: tall tap targets, the call button sized as the primary action | Real API only | Admin JWT; `noindex`, not linked from public nav, excluded from sitemap |
| `/about` | `pages/about.vue` | Static "about us" content | Static | Public |
| `/contact` | `pages/contact.vue` | Static contact info | Static | Public |

`pages/error.vue` (actually `frontend/error.vue` at the app root, Nuxt
convention) handles uncaught errors / 404s app-wide.

## What "works" without a backend

Everything except `/register` (form submits nowhere useful), `/login` +
`/dashboard` (no OTP flow in mock mode), and `/admin` (nothing to moderate)
works purely on `frontend/mocks/towTrucks.ts` + `frontend/data/*`. This is
intentional — see `docs/architecture.md`'s mock/API switch section. If
someone reports "the whole site looks fine but registration/login/admin
don't work," the first question is whether `NUXT_PUBLIC_API_BASE_URL` is set
at all.

## Auth guards are client-side only (know this before assuming security)

The `/dashboard` and `/login` redirects are **route middleware**
(`frontend/middleware/driver-auth.ts`, `driver-guest.ts`) that decide nothing
on the server — the session lives in `localStorage`, so the server genuinely
cannot know. The actual security boundary for driver/admin data is entirely on
the backend (`DriverJwtGuard`/`AdminJwtGuard` on the API routes); these
frontend checks are UX conveniences (don't show an empty/broken dashboard to a
logged-out visitor), not access control. Don't treat a missing client-side
redirect as a security bug in itself; check whether the underlying API call is
actually guarded.

They must stay middleware. The same checks used to sit in each page's
`setup()`, where `navigateTo` can silently return without navigating — a login
that stored the session and then went nowhere until the page was reloaded by
hand. See `docs/auth-and-security.md` § "The redirects are route middleware"
for the mechanism.

## Vehicle-type landing pages

`/manipulator` and `/tsanr-tehnika` answer "what do you need" rather than
"where are you": a crane, or something that can carry a bus. Geography cannot
answer either, and they are what someone with an unusual vehicle arrives
searching for — so they took the header slots that `/regions` and `/yerevan`
used to hold.

**They show the drivers, then the FAQ, and nothing else.** No filter sidebar,
no sort control, no active-filter chips, no "find the nearest" banner, no intro
prose — a breadcrumb, an `<h1>`, the cards, a "show more" button and the FAQ
below them. Someone who lands here has already said what they need: the URL
*is* the filter, and every control on top of it is one more thing between them
and a phone number. The city pages keep all of it because "everyone who covers
this town" is a set worth narrowing; "every manipulator in the country" is
already the answer.

**The FAQ is the one deliberate exception, and its position is the point.** It
is there for search rather than for the visitor who already knows what they
want, so it sits *after* the listing and never delays them. It is rendered
through `FaqSection`, which builds `FAQPage` JSON-LD from the same array it
displays — visible text and structured data cannot describe different
questions, which is what Google treats as a violation. The answers carry the
terms people actually type, including transliterated forms
(«manipulatorov evakuator»), the same way `utils/seoContent.ts` does for the
geography pages. Each page's questions are its own; two landing pages sharing
an FAQ would be duplicate content, and copy-paste is the obvious way to add a
third.

### The area pages — `/manipulator/yerevan`, `/tsanr-tehnika/kotayk`

Eleven areas per type: Yerevan and the ten marzes (`VEHICLE_TYPE_GEOS`). One
component serves all twenty-four URLs — `VehicleTypeListing` with an optional
`geo` prop — so the parent and its areas cannot drift.

**Why they exist.** «մանիպուլյատոր Երևան» is a different query from
«մանիպուլյատոր», and one country-wide page answers it weakly: it is about the
country and its heading says so. This is the same reason
`/regions/:region/:city` exists on the geography axis — a page per question
people actually ask.

**Why marzes and not cities.** Supply. There are far fewer cranes than flatbeds,
so 46 city pages per type would mostly be empty, and empty pages at that volume
are the doorway farm this document already refuses for the 300 settlements.
Eleven areas is the coarsest split that still matches how people search.

**Thin-page rule, same as the landing settlements.** An area page with no
drivers sends `noindex, follow` and stays out of the sitemap — reachable, never
announced. The day a driver registers there it becomes indexable with no code
change. The parent page is never noindexed: it is what the nav links to.

**`[geo]` must 404 what it does not know.** The param matches any string, so
without `findVehicleTypeGeo` the URL `/manipulator/anything` would render
«undefined» in an `<h1>` over the whole country's list and return 200 — a soft
404, which is both what search engines punish and what a crawler finds by
following a stale link.

**Which URLs the sitemap announces is computed from the walk it already does.**
`/tow-trucks/coverage` cannot answer "does Kotayk have a crane" — it is general
discovery and excludes these trucks by construction (`docs/taxonomies.md`). So
the sitemap reuses the per-vehicle-type listing walk and runs `servesRegion` /
`servesYerevan` over the cards, which are the same predicates the pages
themselves filter with. Zero extra requests, and a page cannot be announced here
and render empty there.

### Below the listing is where the words live

These pages were built with **no prose at all**, and the rule was written as
"the pages stay bare". That was a proxy for the real constraint and eventually
contradicted it: a page whose only text is its `<h1>` is thin content, so it
could not rank for the query it existed to answer, so the visitor never arrived
to be un-delayed.

The constraint that actually matters is **order**: nothing between someone who
already knows what they need and a phone number. So the pages now carry, in
this order and strictly after the cards — the area links
(`VehicleTypeGeoLinks`), the body copy (`SeoTextSection`, built by
`utils/vehicleTypeSeo.ts`) and the FAQ. Controls are still banned outright,
above the fold or below it: a filter or a sort would change what the visitor
sees, which is a different thing from text they can ignore.
`frontend/tests/vehicleTypePages.spec.ts` asserts every text block sits after
`TowTruckList`.

The copy itself is composed, not written twice: vocabulary per vehicle type
(`VehicleTypeSeoVocabulary`) plus a place (`VehicleTypeGeo`). Each area page
opens on its own place-specific paragraph and only then shares the explainer
with its siblings — which is the line between one service documented per area
and eleven near-duplicates.

**These pages are the only place their trucks appear.** `manipulator` and
`heavy-duty` are excluded from every geography listing, from the homepage's
featured picks, from the per-area counters and from `/evakuator` — so a page
that is empty here is a driver who is findable nowhere but their own profile
URL. That raises the stakes on the `?vehicleType=` round trip
(`VEHICLE_TYPE_PAGES` entry → query parameter → `buildWhere`): a drift in one
of those slugs used to mean a thin page, and now means an invisible driver. It
is also why the sitemap walks these listings separately —
`docs/taxonomies.md` § "Landing-page-only vehicle types".

With no `v-if="isDesktop"` child and no grid, these pages also sidestep the SSR
auto-placement trap the city pages pin around (`docs/architecture.md`); if a
sidebar ever returns here, that rule returns with it.
`frontend/tests/vehicleTypePages.spec.ts` asserts the page stays bare, that the
FAQ stays *below* the listing, and that the two pages do not share questions —
because the way all of this regresses is someone copying the city page.

Verified end to end against the built server: both routes return 200 with
`ItemList`, `BreadcrumbList` and `FAQPage` JSON-LD, and no filter/sort/CTA
markup. `/tsanr-tehnika` renders its empty state in mock mode because
`frontend/mocks/towTrucks.ts` contains no heavy-duty vehicle — that is the
mock dataset, not the filter.

**Everything about both pages is one object.** `frontend/constants/vehicleTypePages.ts`
holds the slug, the `VehicleType`, the nav label, the heading and the metadata;
the header nav, the sitemap and the breadcrumb all read that same list. A page that is in the nav but missing from the sitemap is
the failure this shape prevents — `/free-routes` was exactly that once.
`frontend/tests/vehicleTypePages.spec.ts` asserts the derivation holds, that
each slug has a page file, and that both geography hubs kept a link.

**Adding a third** means an entry in that file plus a `pages/<slug>.vue` that
renders `VehicleTypeListing`. Nothing else. The page files are thin because
Nuxt routes by filename and the slugs are unrelated words — a single dynamic
route would have to sit at the root and would swallow every other top-level URL.

**Only these two, deliberately.** `flatbed` is most of the fleet, so its page
would be the tow-truck listing with extra steps, and `sliding-platform` is a
detail of how a flatbed loads rather than something people search for.

**Backend.** One query parameter on the existing listing endpoint —
`GET /tow-trucks?vehicleType=…` — not a route of its own, for the same reason
`city`, `district`, `region` and `zone` are parameters: this is the card list,
narrowed. A second endpoint would be a second place for the card shape, the
rating join and the row cap to drift. Two things about it are easy to get
wrong:

- it **narrows** the geography clause and must never be pushed into its `OR`,
  or "manipulators in Kotayk" becomes "everything in Kotayk or every
  manipulator in the country";
- `manipulator` is a **union**, not an equality — see `docs/taxonomies.md`
  § "«Մանիպուլյատոր» is asked twice".

Both are covered by `backend/test/vehicle-type-filter.spec.ts`.

**`/regions` and `/yerevan` were not orphaned.** The footer lists every marz
and every district on every page, and its two column *headings* now link the
hubs themselves. Both keep their sitemap entries.

## Locales — `/ru` and `/en`

The site is Armenian first and serves Russian and English from the same pages
via `@nuxtjs/i18n` with `prefix_except_default`: `hy` has no prefix, the other
two are one path segment. `/yerevan` and `/ru/yerevan` are the same file, the
same data and the same components — only `i18n/locales/<code>.json` differs.

**hy is the source language**, not a translation target. Keys are written
against the Armenian copy that already existed, which is why a missing key is
a bug rather than a fallback: `tests/localeFiles.spec.ts` fails the build if a
key in `hy.json` is absent from `ru.json` or `en.json`, if either file contains
Armenian characters, if an interpolation placeholder differs between the three,
or if a counted message is missing a plural form its language needs (Russian
needs `one`/`few`/`many`, English `one`/`many`, Armenian neither).

**What a locale does NOT change:** slugs, routes and the taxonomy. `/ru/yerevan`
is still `yerevan` — place slugs are identifiers, not words, and translating
them would fork every URL, every analytics row and every stored `serviceAreas`
entry three ways. Place *names* are localised at the point of display
(`usePlaceName`), the geography data itself is not.

**SEO.** Every page emits self-referencing `rel="canonical"` plus `hreflang`
alternates for `hy-AM`, `ru-RU`, `en-US` and `x-default`, and `<html lang>`
follows the active locale. The sitemap lists the Armenian URLs only; the
hreflang annotations on those pages are what lead a crawler to the other two,
which is sufficient but means a locale URL is discovered one hop later than it
would be if the sitemap named it.

**Where the Armenian is deliberate.** Comments, admin-panel copy
(`pages/admin/*`) and the driver dashboard are not translated: the operators
and the drivers are Armenian-speaking, and the surfaces are behind a login. The
public pages are translated, with `pages/privacy.vue` the one known exception
still to do.

## SEO

Every public page calls `useSeoMetaData()` (title/description/canonical/OG
image) — `frontend/composables/useSeoMetaData.ts`. `og-image.png` and the whole
favicon set (`frontend/public/`) are built from the same truck artwork as the
header/footer logo (`evakuators-logo.svg`) — regenerate all of them together if
the mark ever changes, not just the header.

### The favicon set, and why the sizes are what they are

`favicon.svg` is the source of truth; every raster file is rendered from it
(cairosvg for the PNGs, then ImageMagick to pack the ICO):

| File | Size | Consumer |
| --- | --- | --- |
| `favicon.svg` | vector | modern browsers |
| `favicon.png` | 96×96 | **Google Search** |
| `favicon-192.png` | 192×192 | Android Chrome (no web manifest exists) |
| `apple-touch-icon.png` | 180×180 | iOS home screen |
| `favicon.ico` | 16+32+48 in one file | legacy, and blind `/favicon.ico` probes |

Two rules worth not breaking:

- **Google wants a multiple of 48px.** It renders the search-result icon at
  roughly 16px and downsizes itself, and its downscaler produces a better 16px
  than any 16px file we could ship. The set was 32×32-only for a while, which
  is below that recommendation and the most likely reason a stale icon kept
  appearing in search results long after the artwork changed.
- **`sizes` on every `<link>`.** Without it a consumer has to fetch each
  candidate to learn how big it is, and Google in particular then chooses
  unpredictably.

Note also that Google crawls favicons on its **own schedule**, separately from
pages — weeks, sometimes months — and there is no Search Console tool to force
it. Requesting indexing of the homepage is the only nudge available, so after
changing the artwork expect a long tail regardless of correctness.

The 16×16 entry inside the ICO is unavoidably muddy: the mark is detailed
line-art (crane, hook, cab, wheels) and that does not survive 16px, which was a
deliberate design choice made with that trade-off understood. Rendering it
directly from the vector at 16px was measured against downscaling a 192px
render with Lanczos — the direct render is crisper, which is why the pipeline
does that.

Structured
data (JSON-LD) is added via `useJsonLd()` on the homepage (single `Organization`
+ `WebSite` `@graph`, see "Brand identity surfaces" below) and tow truck profile
pages (`AutomotiveBusiness`-style schema via `buildTowTruckBusinessSchema()`).
`frontend/utils/faqContent.ts` builds FAQ
Q&As (rendered via `FaqSection.vue`, with matching `FAQPage` JSON-LD) for the
homepage, `/regions`, and `/free-routes` — `buildHomeFaq()` /
`buildAllRegionsFaq()` / `buildFreeRoutesFaq()`. `frontend/server/routes/
sitemap.xml.ts` generates the sitemap dynamically — `/admin`, `/dashboard`,
`/login` are excluded (`noindex: true` set on those pages' `useSeoMetaData`
calls).

**Every other public route must be listed in that file, and the static ones are
listed by hand.** Region/city/district/tow-truck URLs are generated from
`frontend/data/*` and the API, so adding a city adds itself — but a new
top-level page does not. `/free-routes` shipped missing from the sitemap for
exactly that reason: it was indexable in every other respect (no `noindex`,
canonical set, `BreadcrumbList` + `FAQPage` JSON-LD emitted by
`AppBreadcrumbs.vue` / `FaqSection.vue`, linked from `NAV_LINKS` on every page,
SSR-rendered content) and still never announced to crawlers. If you add a page
under `pages/`, add it here too.

## Listing titles quote live facts (2026-11-19)

Area and vehicle-type listings (`/yerevan`, districts, cities, marzes,
`/manipulator`, `/tsanr-tehnika` and their area pages) build their `<title>` and
meta description from the listing itself: driver count and lowest starting
price (`summarizeListing`, `listingFacts`, `factsTitle` in
`utils/seoContent.ts`; `buildVehicleTypeSeo` in `utils/vehicleTypeSeo.ts`).
Order: query, facts, then the Latin spelling — Google shows about 60
characters, and the facts must be in that part. An empty listing keeps the
regular templated copy. The area FAQs (`buildCityFaq`, `buildRegionFaq`,
`buildYerevanFaq`) quote the same numbers and the `/gner` price range, so the
pages do not share one text and never contradict the price guide. The homepage
title is deliberately not part of this: it stays brand-first (below).

## Brand identity surfaces

The site's name is `Evakuators.am`, spelled that way everywhere. A singular
`.am` domain one letter away belongs to somebody else, and the failure mode of
getting this wrong is silent — nothing breaks, a search engine or an AI
assistant simply attributes the wrong entity.

`SITE_NAME` in `frontend/constants/site.ts` is the only place the string is
written; every surface below derives from it, and
`frontend/tests/brandIdentity.spec.ts` asserts both the derivation and that the
singular spelling appears **nowhere** in the project — including in a comment
explaining why it must not appear. That absolute rule is what makes the check
trustworthy; an exception list would be the first thing a future edit slips
through.

| Surface | Where |
| --- | --- |
| `<title>`, `og:site_name`, canonical | `composables/useSeoMetaData.ts` (every page) |
| `application-name`, `apple-mobile-web-app-title` | `nuxt.config.ts` — hard-coded, since the config is evaluated outside the app's module graph and cannot import `~`; the test pins it against `SITE_NAME` |
| PWA manifest `name` / `short_name` | `public/site.webmanifest` |
| `Organization` + `WebSite` JSON-LD | `utils/schemaOrg.ts` → `buildSiteIdentitySchema()` |
| Logo `alt` | `AppHeader.vue`, `AppFooter.vue` |
| Footer copyright | `AppFooter.vue` |

Three decisions worth not undoing:

- **The homepage title and `<h1>` lead with the brand; every other page leads
  with the service keyword.** The homepage is what a crawler reads to answer
  "what is this site", so it answers in the exact words we want quoted back
  (`SITE_TAGLINE`). Location pages exist to match «էվակուատոր <city>» and are
  built the other way round. Brand is `Evakuators.am`; service is «էվակուատոր»;
  neither replaces the other.
- **One `@graph`, not two scripts.** `Organization` and `WebSite` were separate
  `<script>` blocks that cross-referenced by `@id`. Both were valid, but a
  consumer reading only the first — several do — saw half the identity. They
  now arrive together or not at all, and only the homepage emits them (never
  `/tow-trucks/[slug]`, where the subject is the driver's own business).
- **`display: "browser"` in the manifest.** The manifest exists to declare a
  name to Android Chrome, which otherwise derives one from whichever `<title>`
  happened to be open. It deliberately does not make the site an installable
  standalone app — that would change how it opens for anyone who added it to a
  home screen, which is a product decision, not a metadata one.

Host canonicalisation is nginx's half of the same job: `nginx/evakuators.am.conf`
301s http-apex, http-www and https-www to `https://evakuators.am`, so the
canonical tags the app emits describe an address that is actually the only one
serving content.
