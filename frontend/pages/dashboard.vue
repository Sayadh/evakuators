<script setup lang="ts">
import { serviceCategoriesFor, withService } from '~/constants/services'
import {
  COVERAGE_MODE_OPTIONS,
  hasUncappedCoverage,
  uncappedCoverageReason,
  validateServiceAreaSelection,
  type CoverageMode,
} from '~/constants/serviceAreaLimits'
import { CONTACT_PHONE, SITE_NAME } from '~/constants/site'
import {
  asksDoubleDeck,
  asksTowHitch,
  asksWheelSkates,
  CAPACITY_RANGE_OPTIONS,
  capacityRangeFromTons,
  representativeCapacityTons,
  specialistSpecFieldsFor,
  usesExactCapacity,
  VEHICLE_TYPE_DESCRIPTIONS,
  VEHICLE_TYPE_OPTIONS,
} from '~/constants/vehicles'
import {
  imageRepository,
  mySubscriptionsRepository,
  myTowTruckRepository,
  privacyConsentRepository,
  type DriverProfileChangeStatus,
  type UpdateMyTowTruckPayload,
} from '~/repositories'
import { useDriverAuthStore } from '~/stores/driverAuth'
// VehicleType is a value import, not `import type` — see the manipulator rule
// below, which compares against the enum member itself.
import { LocationType, ServiceType, VehicleType } from '~/types/enums'
import type { SelectOption } from '~/types/common'
import type { TowTruck } from '~/types/towTruck'
import { formatCoordinates, type Coordinates } from '~/utils/coordinates'
import type { MySubscriptionStatus } from '~/types/subscription'
import { extractErrorMessage } from '~/utils/errors'
import { formatDateLong, formatDateNumeric } from '~/utils/formatters'
import { formatProfileValue, profileFieldLabel } from '~/utils/profileChangeLabels'
import { armenianPhoneInputValue, getPhoneHref } from '~/utils/formatPhone'
import {
  findCityLocation,
  findServiceZoneLocation,
  resolveAreaType,
  YEREVAN_REGION_SLUG,
} from '~/utils/geography'
import {
  numberFieldText,
  syncVehicleDependentFields,
  validateSpecialistSpecs,
} from '~/utils/registrationForm'
import { baseCandidatesFor, buildServiceAreas } from '~/utils/serviceAreas'
import { toOptionalFloat } from '~/utils/registrationPayload'
import { isDimension, isPhone, isYear, required, validateField } from '~/utils/validators'
import { formatWorkingHoursRange, splitWorkingHoursRange } from '~/utils/workingHours'

// Signed-out visitors never reach this page. In middleware, not in a top-level
// `await navigateTo(...)` here — see middleware/driver-auth.ts for why that
// version could silently fail to navigate.
definePageMeta({ middleware: 'driver-auth' })

useSeoMetaData({
  title: `Իմ պրոֆիլը | ${SITE_NAME}`,
  description: 'Խմբագրեք ձեր էվակուատորի պրոֆիլը։',
  path: '/dashboard',
  noindex: true,
})

const driverAuth = useDriverAuthStore()

const truck = ref<TowTruck | null>(null)
const loading = ref(true)
const loadError = ref('')

/**
 * Mirrors the registration form field-for-field, minus the two things a driver
 * can't change about themselves (`slug`, main `phone` — shown read-only below).
 * That symmetry is the point: anything asked at sign-up must be fixable here,
 * or the only way to correct a typo is to register all over again.
 */
const form = reactive({
  driverName: '',
  companyName: '',
  secondaryPhone: '',
  whatsapp: '',
  telegram: '',

  vehicleBrand: '',
  vehicleModel: '',
  vehicleYear: '',
  vehicleType: '' as VehicleType | '',
  /** A band slug, exactly as at registration — converted to an exact float on submit */
  capacity: '',
  platformLengthM: '',
  platformWidthM: '',
  /** The specialist technical answers — see SPECIALIST_SPEC_FIELDS */
  craneCapacityTons: '',
  craneReachM: '',
  maxLoadTons: '',
  platformLoadHeightCm: '',
  winch: false,
  manipulator: false,
  wheelSkates: false,
  doubleDeck: false,
  towHitch: false,
  /**
   * «Ծանր տեխնիկայի տեղափոխում», proposed here and approved by a moderator —
   * a dashboard save queues a diff, it does not write (see
   * `docs/api-reference.md` § "Driver edits are moderated"), which is what
   * keeps this a request rather than a self-granted listing.
   */
  heavyEquipment: false,
  servesAllArmenia: false,

  description: '',
  services: [] as ServiceType[],
  workingHoursStart: '',
  workingHoursEnd: '',

  locationName: '',
  regionSlugs: [] as string[],
  citySlugs: [] as string[],

  priceCityCallout: '',
  pricePerKm: '',
  priceWaitingPerHour: '',
  priceNightSurchargePercent: '',
  priceExtraLoading: '',
})

/**
 * Same rule as registration, and shared with it by intent rather than by code:
 * picking «Մանիպուլյատորով էվակուատոր» already answers «Ունի մանիպուլյատոր», so
 * the checkbox is ticked and locked instead of asked twice.
 *
 * CLAUDE.md's "registration and the dashboard must offer the same fields" cuts
 * both ways — a field that behaves differently on the two forms is the same
 * problem as a field missing from one of them. The backend derives it too
 * (`MyTowTruckService.updateMine`), which is the actual boundary; this is the
 * part the driver can see.
 *
 * One direction only: changing the type away does not untick it, because a
 * flatbed carrying a crane is a real vehicle and that `true` may be the
 * driver's own answer.
 */
const isManipulatorType = computed(() => form.vehicleType === VehicleType.Manipulator)
const isHeavyDutyType = computed(() => form.vehicleType === VehicleType.HeavyDuty)

/**
 * Which questions this vehicle gets — the same three resolvers the registration
 * form uses, imported rather than re-derived. That is the parity rule made
 * mechanical: a service added to `MANIPULATOR_SERVICES` or a field added to
 * `SPECIALIST_SPEC_FIELDS` appears on both forms without either page changing.
 */
const serviceCategories = computed(() => serviceCategoriesFor(form.vehicleType))
const specFields = computed(() => specialistSpecFieldsFor(form.vehicleType))
const showCapacityBand = computed(() => !usesExactCapacity(form.vehicleType))
const showWheelSkates = computed(() => asksWheelSkates(form.vehicleType))
const showDoubleDeck = computed(() => asksDoubleDeck(form.vehicleType))
const showTowHitch = computed(() => asksTowHitch(form.vehicleType))

/** «Հաշիվ-ապրանքագիր» as a plain boolean over one slug in `services` */
const providesInvoice = computed<boolean>({
  get: () => form.services.includes(ServiceType.InvoiceProvided),
  set: (value) => {
    form.services = withService(form.services, ServiceType.InvoiceProvided, value)
  },
})

const uncapped = computed(() => hasUncappedCoverage(form))
const uncappedReason = computed(() => uncappedCoverageReason(form))

const coverageMode = computed<CoverageMode>({
  get: () => (form.servesAllArmenia ? 'all-armenia' : 'regions'),
  set: (value) => {
    form.servesAllArmenia = value === 'all-armenia'
  },
})

const coverageModeOptions: SelectOption[] = COVERAGE_MODE_OPTIONS.map((option) => ({
  value: option.value,
  label: option.label,
}))

// One watcher, one shared rule set — see `syncVehicleDependentFields` for what
// each consequence is for, and why all three inputs are watched rather than
// just the type.
watch(
  () => [form.vehicleType, form.manipulator, form.heavyEquipment],
  () => syncVehicleDependentFields(form),
)

const vehicleTypeOptions: SelectOption[] = VEHICLE_TYPE_OPTIONS.map((option) => ({
  value: option.value as string,
  label: option.label,
}))

const vehicleTypeHints = VEHICLE_TYPE_OPTIONS.map((option) => ({
  label: option.label,
  description: VEHICLE_TYPE_DESCRIPTIONS[option.value],
}))

/** v-model wrapper that keeps a phone field locked to +374 + up to 8 digits */
function armenianPhoneModel(key: 'secondaryPhone' | 'whatsapp') {
  return computed<string>({
    get: () => form[key],
    set: (value) => {
      form[key] = armenianPhoneInputValue(value)
    },
  })
}

const secondaryPhoneModel = armenianPhoneModel('secondaryPhone')
const whatsappModel = armenianPhoneModel('whatsapp')

const errors = reactive<Record<string, string>>({
  driverName: '',
  secondaryPhone: '',
  whatsapp: '',
  vehicleBrand: '',
  vehicleYear: '',
  vehicleType: '',
  capacity: '',
  platformDimensions: '',
  // Set by the shared `validateSpecialistSpecs`, which clears every one of
  // them first — a field that stopped being shown must stop reporting.
  craneCapacityTons: '',
  craneReachM: '',
  maxLoadTons: '',
  platformLoadHeightCm: '',
  locationName: '',
  regionSlugs: '',
  citySlugs: '',
  /** Only an uncapped driver picks a base explicitly — see `basePlaceSlug` */
  baseSlug: '',
})

const saving = ref(false)
const saveError = ref('')
/**
 * A save no longer publishes anything — it queues an edit for review, and this
 * is what says so.
 *
 * Three outcomes, and they are genuinely different things to tell a driver:
 * `'queued'` (a moderator will look at it), `'unchanged'` (nothing differed, so
 * nothing was queued — the form submits every field whether or not it was
 * touched, so this is easy to reach by accident), and `false` (nothing has been
 * submitted yet this session).
 */
const saveOutcome = ref<'queued' | 'unchanged' | false>(false)

/* ── The moderation queue ─────────────────────────────────────────────────
 *
 * Every field on this page is moderated. A driver's save used to go straight
 * into the public listing; it now creates a `ProfileChangeRequest` holding only
 * what differs, and the live profile is untouched until an admin approves.
 *
 * This page therefore has to answer three questions it never had before: is
 * something waiting, what exactly is in it, and — if the last attempt was
 * refused — why.
 */
const profileChange = ref<DriverProfileChangeStatus | null>(null)
const withdrawing = ref(false)

const pendingFields = computed(() => profileChange.value?.pending?.fields ?? [])
const lastRejection = computed(() =>
  profileChange.value?.lastReviewed?.status === 'REJECTED'
    ? profileChange.value.lastReviewed
    : null,
)

async function loadProfileChange(): Promise<void> {
  try {
    profileChange.value = await myTowTruckRepository.getProfileChange()
  } catch {
    // Never surfaced. The banner is extra context on a page whose real job is
    // the form, and a failed status read must not look like a failed save.
  }
}

/**
 * Withdraws the queued edit.
 *
 * The live profile was never touched, so there is nothing to roll back — this
 * only frees the one pending slot. Offered because the alternative for a driver
 * who queued something by mistake is to wait for a rejection.
 */
async function withdrawProfileChange(): Promise<void> {
  if (!(await confirmDialog('Հետ վերցնե՞լ ուղարկված փոփոխությունները։'))) return

  withdrawing.value = true
  try {
    await myTowTruckRepository.withdrawProfileChange()
    saveOutcome.value = false
    await loadProfileChange()
  } catch (error) {
    saveError.value = extractErrorMessage(error, 'Հետ վերցնել չհաջողվեց։')
  } finally {
    withdrawing.value = false
  }
}

/**
 * The gallery, as ONE ordered list whose first slot is the main photo.
 *
 * ## Why one list and not "existing" + "new"
 *
 * `applyGallery` on the backend rewrites every `position` from the array index
 * it is sent, so **index 0 IS the main photo** — the one the listing card and
 * every search result show. While this screen held two separate arrays
 * (uploaded-already and picked-just-now) that fact was true by accident: the
 * main photo was whatever happened to sort first after the two were
 * concatenated, and a driver who wanted to change it had no way to say so.
 *
 * As one list the order is the answer, the form can show the main photo on its
 * own — the way registration already asks for it — and replacing it is writing
 * slot 0.
 *
 * A `shallowRef` deliberately: `File` objects have no business going through
 * Vue's `reactive()` proxy, so every change REASSIGNS `.value` rather than
 * mutating in place. An in-place `push`/`splice` would not notify anything.
 */
interface ExistingPhoto {
  id: number
  url: string
}

interface PickedPhoto {
  file: File
  preview: string
  /**
   * Set once this file has been uploaded, so a retry does not upload it again.
   *
   * Uploads are one throttled request per photo (10/60s per IP) and the save
   * itself can still be rejected afterwards (description too short, and so
   * on). Without this, every retry re-uploads every photo — so the second
   * attempt can hit a 429 the driver cannot act on, and each abandoned attempt
   * leaves orphans in Storage. It lives on the slot rather than in a parallel
   * array of indexes, which is what it was before: an id that travels WITH its
   * file cannot be shifted onto a different photo by a removal.
   */
  uploadedId?: number
}

type GallerySlot = ExistingPhoto | PickedPhoto

const gallery = shallowRef<GallerySlot[]>([])

function isExistingPhoto(slot: GallerySlot): slot is ExistingPhoto {
  return 'id' in slot
}

function photoSrc(slot: GallerySlot): string {
  return isExistingPhoto(slot) ? slot.url : slot.preview
}

const mainPhoto = computed<GallerySlot | null>(() => gallery.value[0] ?? null)
const extraPhotos = computed<GallerySlot[]>(() => gallery.value.slice(1))

const MAX_GALLERY_PHOTOS = 6

/**
 * Replaces the main photo — the whole reason this slot is separate.
 *
 * Replace, not "add": a listing must always keep at least one photo (the
 * backend rejects an empty `imageIds`), and the main slot is what guarantees
 * it. There is no × on it for the same reason; the way to change the first
 * thing customers see is to put a different picture there.
 */
function onMainImageChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (input) input.value = ''
  if (!file) return

  const previous = gallery.value[0]
  if (previous && !isExistingPhoto(previous)) URL.revokeObjectURL(previous.preview)

  const next = { file, preview: URL.createObjectURL(file) }
  gallery.value = gallery.value.length > 0 ? [next, ...gallery.value.slice(1)] : [next]
}

function onExtraImagesChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const allowed = MAX_GALLERY_PHOTOS - gallery.value.length
  const files = Array.from(input.files ?? []).slice(0, Math.max(allowed, 0))
  if (input) input.value = ''
  if (files.length === 0) return

  gallery.value = [
    ...gallery.value,
    ...files.map((file) => ({ file, preview: URL.createObjectURL(file) })),
  ]
}

/** `index` counts within the EXTRAS, so slot 0 — the main photo — is unreachable */
function removeExtraImage(index: number): void {
  const slot = gallery.value[index + 1]
  if (!slot) return
  if (!isExistingPhoto(slot)) URL.revokeObjectURL(slot.preview)
  gallery.value = gallery.value.filter((_, i) => i !== index + 1)
}

onBeforeUnmount(() => {
  for (const slot of gallery.value) {
    if (!isExistingPhoto(slot)) URL.revokeObjectURL(slot.preview)
  }
})

function fillFormFromTruck(data: TowTruck): void {
  form.driverName = data.driverName
  form.companyName = data.companyName ?? ''
  form.secondaryPhone = data.secondaryPhone ?? ''
  form.whatsapp = data.whatsapp ?? ''
  form.telegram = data.telegram ?? ''

  form.vehicleBrand = data.vehicle.brand
  form.vehicleModel = data.vehicle.model
  form.vehicleYear = data.vehicle.year.toString()
  form.vehicleType = data.vehicle.type
  // The band, for the drivers who are asked for a band. A specialist is asked
  // for `maxLoadTons` above instead, and `syncVehicleDependentFields` clears
  // this the moment the type says so — see `usesExactCapacity`.
  form.capacity = capacityRangeFromTons(data.vehicle.capacityTons)
  // See `numberFieldText`: a stored 0 rendered as "0", which `isDimension`
  // then rejected — so a driver in that state could never save their profile.
  form.platformLengthM = numberFieldText(data.vehicle.platformLengthM)
  form.platformWidthM = numberFieldText(data.vehicle.platformWidthM)
  form.craneCapacityTons = numberFieldText(data.vehicle.craneCapacityTons)
  form.craneReachM = numberFieldText(data.vehicle.craneReachM)
  form.maxLoadTons = numberFieldText(data.vehicle.maxLoadTons)
  form.platformLoadHeightCm = numberFieldText(data.vehicle.platformLoadHeightCm)
  form.winch = data.vehicle.winch
  form.manipulator = data.vehicle.manipulator
  form.wheelSkates = data.vehicle.wheelSkates
  form.doubleDeck = data.vehicle.doubleDeck
  form.towHitch = data.vehicle.towHitch
  // Owner-only field — the public profile withholds it, `/my/tow-truck` sends
  // it back so the driver can see the state of their own request.
  form.heavyEquipment = data.vehicle.heavyEquipment ?? false
  form.servesAllArmenia = data.servesAllArmenia

  form.description = data.description
  form.services = [...data.services]
  const { start, end } = splitWorkingHoursRange(data.workingHoursText)
  form.workingHoursStart = start
  form.workingHoursEnd = end

  form.locationName = data.location.name
  // The stored placement, so an uncapped driver sees their own base selected
  // rather than an empty select they have to re-answer. Ignored for a capped
  // driver, whose base is inferred from their coverage list as it always was.
  chosenBaseSlug.value = data.location.citySlug ?? data.location.districtSlug ?? ''
  // A `region` entry is coverage, not a city — an uncapped driver's marz list
  // lives in `regionSlugs` below, and putting its slugs in `citySlugs` would
  // put a marz slug through `cityOrDistrictLabel` and render the raw slug.
  form.citySlugs = data.serviceAreas
    .filter((area) => area.type !== LocationType.Region)
    .map((area) => area.slug)
  // Regions aren't stored — they're implied by the areas. Yerevan districts map
  // to the pseudo-region, real cities to their own marz, and road corridors to
  // theirs (static lookups, no request). Deduped because two cities of one marz
  // must not tick it twice.
  //
  // The corridor branch is not optional. `findCityLocation` returns null for a
  // zone slug, and the `.filter(Boolean)` below then drops it silently — so a
  // driver whose coverage was a corridor used to load with that marz missing:
  // its group never rendered, the corridor was invisible and unremovable, and a
  // driver covering ONLY a corridor got zero regions and could not save at all
  // ("Ընտրեք 1-2 մարզ" against a form they had no way to satisfy). Now that
  // `regionSlugs` also decides the coverage budget and is sent to the backend,
  // the same gap would have handed them the wrong limit as well.
  form.regionSlugs = [
    ...new Set(
      data.serviceAreas
        .map((area) => {
          // A marz-wide area IS the region — an uncapped driver's whole answer.
          // Without this branch `findCityLocation('syunik')` returns null, the
          // filter below drops it, and the driver loads with no regions ticked
          // and no way to see or change coverage they definitely have.
          if (area.type === LocationType.Region) return area.slug
          if (area.type === LocationType.District) return YEREVAN_REGION_SLUG
          if (area.type === LocationType.Route) {
            return findServiceZoneLocation(area.slug)?.regionSlug
          }
          return findCityLocation(area.slug)?.regionSlug
        })
        .filter((slug): slug is string => Boolean(slug)),
    ),
  ]

  form.priceCityCallout = numberFieldText(data.pricing?.cityCallout)
  form.pricePerKm = numberFieldText(data.pricing?.perKm)
  form.priceWaitingPerHour = numberFieldText(data.pricing?.waitingPerHour)
  form.priceNightSurchargePercent = numberFieldText(data.pricing?.nightSurchargePercent)
  form.priceExtraLoading = numberFieldText(data.pricing?.extraLoading)
  // The gallery is rebuilt from the server's copy, picked-but-unpublished
  // photos and all — cleared here and only here.
  //
  // A queued save keeps them, so that saving twice does not drop a photo out of
  // the pending edit (see onSubmit). This runs when the profile is loaded
  // fresh, which is the one moment the server's copy is authoritative:
  // whatever was approved is in `imageDetails` now, and whatever was not is a
  // choice the driver can make again.
  for (const slot of gallery.value) {
    if (!isExistingPhoto(slot)) URL.revokeObjectURL(slot.preview)
  }
  // `imageDetails` arrives in IMAGE_ORDER — position, then id — so its first
  // entry is the main photo, which is what this screen's first slot means.
  gallery.value = data.imageDetails ? [...data.imageDetails] : []
}

/**
 * The subscription gate.
 *
 * Two states this page reacts to, both decided by the backend rather than by
 * comparing dates here — `SubscriptionActiveGuard` enforces the same rule on
 * the API, and a second copy of it in the browser is how the two end up
 * disagreeing about whether a driver may edit their profile.
 *
 * - `locked` replaces the entire dashboard with the payment block. Structural,
 *   like the password gate above it: there is nothing behind it to tab into.
 * - `due-soon` shows the reminder dialog below, and leaves everything usable.
 *
 * A driver who has never been billed is neither (see `isLockedOut` on the
 * backend), so nothing here changes for them.
 */
const subscription = ref<MySubscriptionStatus | null>(null)
const paymentReminderOpen = ref(false)

/**
 * One dialog, three moments — each a different thing to say, and the last one
 * is a different thing to say it ABOUT: by then the profile is already off the
 * site, so a warning about what will happen would be describing the past.
 */
type PaymentMoment = 'due-soon' | 'overdue' | 'deactivated'

const paymentMoment = computed<PaymentMoment | null>(() => {
  const status = subscription.value
  if (!status) return null
  // Deactivation is not a billing moment: an admin took this page off the site
  // and the driver is told so whether or not a gateway exists to pay through.
  if (!status.isActive) return 'deactivated'
  // The two money moments say "pay", so neither is said while there is nothing
  // to pay with — `locked` is already false in that state, `due-soon` is not.
  if (!status.paymentsEnabled) return null
  if (status.locked) return 'overdue'
  return status.status === 'due-soon' ? 'due-soon' : null
})

const PAYMENT_MOMENT_TITLE: Record<PaymentMoment, string> = {
  'due-soon': 'Վճարման ժամկետը մոտենում է',
  overdue: 'Վճարման ժամկետը սպառվել է',
  deactivated: 'Ձեր էջն ապաակտիվացված է',
}

async function loadSubscription(): Promise<void> {
  try {
    subscription.value = await mySubscriptionsRepository.getStatus()
    // Every visit, in both states, not once-and-remembered: before the lapse
    // this is the last thing standing between a driver and a locked dashboard,
    // and after it, it is the only place the consequence is spelled out. A
    // dismissal they made four days ago is not a reason to stop telling them.
    //
    // Never at the same time as the consent dialog, though. Both teleport to
    // `body` at the same z-index, so the mandatory one covers this one
    // completely — its «Հասկացա» unreachable — and closing the consent dialog
    // then resets the shared `body.overflow` while this one is still open,
    // leaving the page scrolling behind a fixed overlay. Consent is mandatory
    // and comes first; this is shown on the next load, which for a driver in
    // either payment state is minutes away.
    paymentReminderOpen.value = paymentMoment.value !== null && !requiresConsent.value
  } catch {
    // Never surfaced, and deliberately fails OPEN: if this read breaks, the
    // dashboard behaves exactly as it did before any of this existed rather
    // than locking a paid-up driver out over a failed request.
    subscription.value = null
  }
}

async function load(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    // `allSettled`, not `all`, and that is not a style choice.
    //
    // `getMine()` is refused with 403 for a DEACTIVATED driver by design
    // (`MyTowTruckService.getMine`). `Promise.all` rejects the moment it does,
    // WITHOUT waiting for the status read — so `loading` would go false with
    // `subscription` still null, the gate below (which needs it) could not
    // render, and the error branch would win. That is exactly the failure the
    // branch ordering was changed to fix, reintroduced one line earlier.
    //
    // Both settle here, so by the time anything renders the gate has its
    // answer. `loadSubscription` never rejects — it has its own catch — so
    // only the profile's rejection is re-thrown.
    const [profile] = await Promise.allSettled([
      myTowTruckRepository.getMine(),
      loadSubscription(),
    ])
    if (profile.status === 'rejected') throw profile.reason
    truck.value = profile.value
    fillFormFromTruck(profile.value)
  } catch (error) {
    loadError.value = extractErrorMessage(error, 'Պրոֆիլը բեռնել չհաջողվեց։ Կրկին մուտք գործեք։')
  } finally {
    loading.value = false
  }
}

/**
 * The privacy-consent block, for drivers who were published before consent was
 * ever asked for.
 *
 * ## Why the API is asked, when the session already carries a flag
 *
 * `driverAuth.requiresPrivacyConsent` is cached in `localStorage` at login and
 * a driver's session lasts 30 days, so it goes stale in both directions: a
 * policy bumped to 1.2 leaves a cached `false` that would let a driver past a
 * block they now owe, and a consent given in another tab leaves a cached `true`
 * that would keep showing the dialog to somebody who already answered it. This
 * read is the authority; the cached flag exists only so the first paint is
 * right.
 *
 * ## Why `false` here is not a flash of the dashboard
 *
 * It starts `false` and is set from the cached flag when the page mounts (see
 * `load()`), which is after the first render — so the initial value is what
 * the server renders, and `false` would show the whole dashboard to a driver
 * who owes a consent if anything else were ready. Nothing else is: `loading`
 * is `true` until the profile arrives, and the consent gate is checked ahead
 * of it in the branch chain below. That ordering is what makes the initial
 * value harmless, so leave it as one.
 */
const requiresConsent = ref(false)
const consentSubmitting = ref(false)
const consentError = ref('')

async function loadConsentStatus(): Promise<void> {
  try {
    const status = await privacyConsentRepository.getStatus()
    requiresConsent.value = status.requiresPrivacyConsent
    driverAuth.syncPrivacyConsent(status.requiresPrivacyConsent)
  } catch {
    // Deliberately silent, and deliberately NOT falling back to "blocked".
    //
    // A network blip must not lock a driver out of their own dashboard behind a
    // dialog whose confirm button would also fail. The cached flag from login
    // is left standing, which is the best answer available: it was correct at
    // login and is wrong only across a version bump. A driver who slips through
    // one failed read is asked again on their next load, and the backend still
    // holds the record either way.
  }
}

async function onConsentConfirmed(): Promise<void> {
  if (consentSubmitting.value) return

  consentSubmitting.value = true
  consentError.value = ''
  try {
    const status = await privacyConsentRepository.accept()
    requiresConsent.value = status.requiresPrivacyConsent
    driverAuth.syncPrivacyConsent(status.requiresPrivacyConsent)
  } catch (error) {
    consentError.value = extractErrorMessage(
      error,
      'Համաձայնությունը պահպանել չհաջողվեց։ Ստուգեք կապը և փորձեք կրկին։',
    )
  } finally {
    consentSubmitting.value = false
  }
}

/**
 * «Չեղարկել» on the mandatory dialog ends the session.
 *
 * Nothing is recorded — there is no "declined" row, because a refusal is not a
 * consent and storing it would be keeping data about someone who just told us
 * not to. What happens instead is the honest consequence: without consent we
 * cannot let them manage a published profile, so the session ends and they land
 * on the login page, exactly as `logout()` does everywhere else on this page.
 *
 * `replace`, for the same reason `logout()` uses it: Back must not return to a
 * dashboard they no longer have a session for.
 */
async function onConsentCancelled(): Promise<void> {
  driverAuth.logout()
  await navigateTo('/login', { replace: true })
}

onMounted(() => {
  if (!driverAuth.isLoggedIn) return
  requiresConsent.value = driverAuth.requiresPrivacyConsent
  void load()
  void loadProfileChange()
  void loadConsentStatus()
})

const is247 = computed(() => form.services.includes(ServiceType.Available247))

function toOptionalInt(value: string): number | undefined {
  const trimmed = value.trim()
  return trimmed ? Number(trimmed) : undefined
}

/**
 * Structural placement slug: the first selected area that is an actual place.
 *
 * `citySlug`/`districtSlug` is what the browsing pages filter on, so it has to
 * be a city or a district. Road corridors are neither — a truck cannot be
 * "based in" «Գառնի–Գեղարդ», and writing a corridor slug into `citySlug` would
 * put the driver in a city listing that does not exist. A driver whose ONLY
 * coverage is corridors has no structural placement at all, which the backend
 * already allows (both columns are nullable) and which the region rollup in
 * `servesRegion` covers.
 */
function findPlaceSlug(slugs: string[]): string | undefined {
  return slugs.find((slug) => resolveAreaType(slug) !== LocationType.Route)
}

/**
 * The places this driver may be based in — their coverage list, or (uncapped)
 * the settlements of the marzes they cover. Shared with the admin review page.
 */
const baseCandidates = computed(() => baseCandidatesFor(form))

/**
 * The base the profile is filed under — read from the saved profile, never
 * chosen here.
 *
 * ## Why the driver cannot change it
 *
 * The base decides which city page the truck is filed under, whether it counts
 * as a local driver there, and — since top placements are sold — which town's
 * first position it is eligible for. A driver who bought the top of Abovyan
 * could otherwise move to another town the next day and spend the rest of the
 * term there, having paid for somewhere else.
 *
 * It is an admin field now, changed on the admin page. The backend enforces
 * that on its own (`CARRY_FROM_CURRENT` in `profile-change-diff.ts` reads the
 * placement from the stored profile and ignores whatever this form sends), so
 * this is the honest half of the same rule rather than the rule itself.
 *
 * The driver keeps full control of where they SERVE. Only where they are
 * BASED is fixed.
 */
const chosenBaseSlug = ref('')

/**
 * Still sent, because `buildServiceAreas` needs it to keep the base inside the
 * coverage list — `assertPlacementIsServed` refuses a truck filed under a place
 * it does not serve. The stored value wins; the fallback covers a truck that
 * has no base at all, which an admin cleanup can legitimately leave behind.
 */
const basePlaceSlug = computed(
  () => chosenBaseSlug.value || (uncapped.value ? undefined : findPlaceSlug(form.citySlugs)),
)

/** The base's own name, for the read-only line that replaced the picker */
const baseLabel = computed(
  () =>
    baseCandidates.value.find((candidate) => candidate.slug === chosenBaseSlug.value)?.name ??
    truck.value?.location.name ??
    '',
)

function validate(): boolean {
  errors.driverName = validateField(form.driverName, [required('Լրացրեք Անուն Ազգանունը')]) ?? ''
  errors.secondaryPhone = validateField(form.secondaryPhone, [isPhone()]) ?? ''
  errors.whatsapp = validateField(form.whatsapp, [isPhone()]) ?? ''
  errors.vehicleBrand = validateField(form.vehicleBrand, [required('Լրացրեք մեքենայի մակնիշը')]) ?? ''
  errors.vehicleYear = validateField(form.vehicleYear, [required(), isYear()]) ?? ''
  errors.vehicleType = validateField(form.vehicleType, [required('Ընտրեք մեքենայի տեսակը')]) ?? ''
  // The band OR the exact figure, never both — the same single rule
  // registration applies (see `usesExactCapacity`), imported rather than
  // restated so the two forms cannot start disagreeing about which is required.
  errors.capacity = usesExactCapacity(form.vehicleType)
    ? ''
    : validateField(form.capacity, [required('Ընտրեք առավելագույն բեռնատարողությունը')]) ?? ''
  validateSpecialistSpecs(form, errors)
  // Optional, but both-or-neither — same rule as the working-hours pair
  errors.platformDimensions =
    validateField(form.platformLengthM, [isDimension()]) ??
    validateField(form.platformWidthM, [isDimension()]) ??
    (Boolean(form.platformLengthM.trim()) !== Boolean(form.platformWidthM.trim())
      ? 'Լրացրեք և՛ երկարությունը, և՛ լայնությունը, կամ թողեք երկուսն էլ դատարկ'
      : '')
  errors.locationName = validateField(form.locationName, [required('Լրացրեք հիմնական վայրը')]) ?? ''
  // The «1-2 մարզ» wording is wrong for an uncapped driver, who may pick as
  // many as they work in, and for one who answered «Ամբողջ Հայաստան», who has
  // answered already — so the region rule moves inside the shared validator,
  // which can see who is being asked.
  errors.regionSlugs =
    uncapped.value || form.regionSlugs.length > 0 ? '' : 'Ընտրեք 1-2 մարզ'
  // Same rule and same message as registration — a driver must be able to fix
  // afterwards exactly what they were allowed to choose at sign-up. This is
  // also the check a driver approved before the cap existed meets on their next
  // save: their stored coverage is left alone, but changing anything means
  // bringing it within the limit first.
  errors.citySlugs = validateServiceAreaSelection(form.regionSlugs, form.citySlugs, form)

  // The base is not chosen on this page any more, so there is no "you did not
  // pick one" to report. What IS still the driver's to get wrong is dropping
  // their own base out of their coverage: `assertPlacementIsServed` refuses a
  // truck filed under a place it does not serve, and refusing it here names the
  // control the driver is actually looking at instead of failing later, on a
  // moderator's Approve button, with a message neither of them can act on.
  errors.baseSlug =
    chosenBaseSlug.value && !baseCandidates.value.some((c) => c.slug === chosenBaseSlug.value)
      ? `${baseLabel.value} — ձեր հիմնական վայրն է, այն պետք է մնա սպասարկվող տարածքների մեջ`
      : ''

  return Object.values(errors).every((error) => !error)
}

async function submit(): Promise<void> {
  saveError.value = ''
  saveOutcome.value = false

  if (!validate()) {
    saveError.value = 'Ստուգիր նշված դաշտերը'
    return
  }

  // Fully optional — a driver may leave both 24/7 unselected and hours
  // unset. Only flag it when exactly one of the two times got filled in,
  // since that combination can't be saved as a valid range either way.
  if (Boolean(form.workingHoursStart) !== Boolean(form.workingHoursEnd)) {
    saveError.value = 'Լրացրեք և՛ սկիզբը, և՛ ավարտը, կամ թողեք երկուսն էլ դատարկ'
    return
  }

  saving.value = true
  try {
    const hasFullHours = Boolean(form.workingHoursStart) && Boolean(form.workingHoursEnd)

    // Structural placement, derived exactly as approve() derives it: a Yerevan
    // district truck has a districtSlug and no region, a real city has both —
    // and a corridor is skipped entirely (see findPlaceSlug).
    //
    // For an uncapped driver the candidates come from the marzes they cover
    // rather than from a city list they were never asked for; `basePlaceSlug`
    // keeps whichever of the two applies.
    const primarySlug = basePlaceSlug.value

    // Resolved here, not on the backend, which has no geography at all — the
    // same contract the admin approval flow follows (see ServiceAreaDto), and
    // the same builder the review page uses so a marz-wide coverage answer
    // cannot be stored two different ways.
    const serviceAreas = buildServiceAreas({ ...form, baseSlug: primarySlug })
    const primaryType = primarySlug ? resolveAreaType(primarySlug) : undefined

    const payload: UpdateMyTowTruckPayload = {
      driverName: form.driverName.trim(),
      // All four are sent even when empty — '' is how the backend is told to
      // clear the field, while omitting the key means "leave it alone".
      // Sending `undefined` for a box the driver just emptied is how a value
      // became impossible to remove: they cleared WhatsApp, saved, and the old
      // number was still on their card because the request never mentioned it.
      companyName: form.companyName.trim(),
      secondaryPhone: form.secondaryPhone.trim(),
      whatsapp: form.whatsapp.trim(),
      telegram: form.telegram.trim(),

      vehicleBrand: form.vehicleBrand.trim(),
      vehicleModel: form.vehicleModel.trim() || undefined,
      vehicleYear: Number(form.vehicleYear),
      vehicleType: form.vehicleType || undefined,
      // The exact figure wins when there is one — the same preference
      // `AdminService.approve` applies, so a self-edited specialist truck and
      // an approved one land on identical values and keep matching the same
      // capacity filter. See `usesExactCapacity`.
      capacityTons:
        toOptionalFloat(form.maxLoadTons) ?? representativeCapacityTons(form.capacity),
      platformLengthM: toOptionalFloat(form.platformLengthM),
      platformWidthM: toOptionalFloat(form.platformWidthM),
      craneCapacityTons: toOptionalFloat(form.craneCapacityTons),
      craneReachM: toOptionalFloat(form.craneReachM),
      maxLoadTons: toOptionalFloat(form.maxLoadTons),
      platformLoadHeightCm: toOptionalFloat(form.platformLoadHeightCm),
      winch: form.winch,
      manipulator: form.manipulator,
      wheelSkates: form.wheelSkates,
      doubleDeck: form.doubleDeck,
      towHitch: form.towHitch,
      // Queued for moderation like everything else on this form — a save does
      // not write (see `docs/api-reference.md` § "Driver edits are moderated").
      heavyEquipment: form.heavyEquipment,
      servesAllArmenia: form.servesAllArmenia,

      description: form.description.trim(),
      services: form.services,
      workingHoursText:
        is247.value || !hasFullHours
          ? undefined
          : formatWorkingHoursRange(form.workingHoursStart, form.workingHoursEnd),

      locationName: form.locationName.trim(),
      serviceAreas,
      // Not stored — it tells the backend's cap whether this is one marz or
      // two, which `serviceAreas` cannot say on its own.
      regionSlugs: form.regionSlugs,
      ...(primaryType === LocationType.District
        ? { districtSlug: primarySlug }
        : primaryType === LocationType.City
          ? { citySlug: primarySlug, regionSlug: findCityLocation(primarySlug as string)?.regionSlug }
          : {}),

      priceCityCallout: toOptionalInt(form.priceCityCallout),
      pricePerKm: toOptionalInt(form.pricePerKm),
      priceWaitingPerHour: toOptionalInt(form.priceWaitingPerHour),
      priceNightSurchargePercent: toOptionalInt(form.priceNightSurchargePercent),
      priceExtraLoading: toOptionalInt(form.priceExtraLoading),
    }

    // Only the slots that have not been uploaded yet — a retry resumes rather
    // than starting over. See `PickedPhoto.uploadedId`.
    for (const slot of gallery.value) {
      if (!isExistingPhoto(slot) && slot.uploadedId === undefined) {
        const image = await imageRepository.upload(slot.file)
        slot.uploadedId = image.id
      }
    }
    // In gallery order, so the FIRST id is the main photo — `applyGallery`
    // rewrites every position from this array's index.
    //
    // Deduplicated, because one id can legitimately appear twice: once an edit
    // is approved the photo joins `imageDetails`, while the slot that uploaded
    // it may still be in hand. Sending it twice would put the same photo in
    // the gallery twice and make the diff look like a change on a save that
    // changed nothing.
    payload.imageIds = [
      ...new Set(
        gallery.value
          .map((slot) => (isExistingPhoto(slot) ? slot.id : slot.uploadedId))
          .filter((id): id is number => id !== undefined),
      ),
    ]

    // The response is the queue status, not a profile: nothing was published,
    // so `truck` is deliberately NOT reassigned and the form is not refilled.
    // Refilling it from a profile that has not changed would silently discard
    // the driver's own edits the instant they submitted them.
    const status = await myTowTruckRepository.updateMine(payload)
    saveOutcome.value = status.pending ? 'queued' : 'unchanged'
    if (status.pending) {
      profileChange.value = status
    } else {
      // Nothing was queued, so this response says nothing about the queue — its
      // `lastReviewed` is null because the endpoint that answers a submission
      // has no reason to look one up. Assigning it would wipe a rejection
      // banner the driver still needs to read, on a save that changed nothing.
      await loadProfileChange()
    }

    // The picked files and their ids are deliberately NOT cleared here.
    //
    // They used to be, with a comment saying they were "attached to the profile
    // now" — which was true while a save was a write and is false now that it
    // queues. Nothing is attached until a moderator approves, so a driver who
    // added a photo, saved, then fixed a typo and saved again would have sent a
    // second payload without those ids: the queued edit would be replaced by
    // one that had lost the photo, the upload would become an orphan, and
    // nothing on screen would have said so.
    //
    // Keeping them means the next save resubmits the same edit, which is what
    // the driver expects, and each slot's own `uploadedId` still prevents
    // re-uploading the same file. `load()` rebuilds the gallery from the
    // server's copy once the page is opened again.
  } catch (error) {
    saveError.value = extractErrorMessage(error, 'Պահպանել չհաջողվեց, ստուգիր դաշտերը։')
  } finally {
    saving.value = false
  }
}

/* ── Base parking coordinates ────────────────────────────────────────────────
 *
 * Deliberately OUTSIDE the big profile form, with its own dialog and its own
 * request (`PATCH /my/tow-truck/coordinates`).
 *
 * Two reasons. The value is a single indivisible pair that a driver sets once
 * and then rarely touches, so burying it among thirty other fields would mean
 * scrolling past it forever; and every driver approved before this feature
 * existed has none, which makes "you have not set this yet" a state the page
 * has to show and act on, not a blank input among other blank inputs.
 *
 * It also keeps the main Save honest: a driver fixing a typo in their price
 * list should not have their coordinates re-submitted as a side effect, and a
 * coordinate that fails validation should not block a save that has nothing to
 * do with it.
 */
const coordinatesDialogOpen = ref(false)
const savingCoordinates = ref(false)
const coordinatesError = ref('')
const coordinatesSuccess = ref(false)

/** The stored pair in canonical form — also what pre-fills the dialog */
const currentCoordinates = computed(() =>
  formatCoordinates(truck.value?.location.latitude, truck.value?.location.longitude),
)

const hasCoordinates = computed(() => currentCoordinates.value !== '')

function openCoordinatesDialog(): void {
  coordinatesError.value = ''
  coordinatesSuccess.value = false
  coordinatesDialogOpen.value = true
}

/**
 * The dialog has already parsed and range-checked what was typed, so this only
 * has to deal with the request. On failure the dialog stays open holding the
 * driver's text and showing the backend's own message — closing it would throw
 * away what they typed for a problem they might fix in one keystroke.
 */
async function saveCoordinates(coordinates: Coordinates): Promise<void> {
  savingCoordinates.value = true
  coordinatesError.value = ''
  try {
    // Queued, not saved — the base location is as public a claim as a service
    // area, so it goes through the same review. `truck` is therefore NOT
    // reassigned: the marker on this page still shows the pair that is live,
    // which is the honest thing to show while a new one waits.
    const status = await myTowTruckRepository.updateCoordinates(
      coordinates.latitude,
      coordinates.longitude,
    )
    profileChange.value = status
    coordinatesDialogOpen.value = false
    coordinatesSuccess.value = true
  } catch (error) {
    coordinatesError.value = extractErrorMessage(
      error,
      'Կոորդինատները պահպանել չհաջողվեց։ Ստուգեք կապը և փորձեք կրկին։',
    )
  } finally {
    savingCoordinates.value = false
  }
}

async function logout(): Promise<void> {
  driverAuth.logout()
  // `replace`, so Back does not return to a dashboard the driver has just
  // signed out of — `driver-auth` would bounce them to /login anyway, but only
  // after a flash of a page they no longer have a session for.
  await navigateTo('/login', { replace: true })
}
</script>

<template>
  <div class="container dashboard-page">
    <header class="dashboard-header">
      <h1>Իմ պրոֆիլը</h1>
      <AppButton variant="outline" size="sm" @click="logout">Դուրս գալ</AppButton>
    </header>

    <!-- The consent gate comes FIRST, above the password gate, and the order is
         deliberate: permission to publish this person's data is a precondition
         for us holding it at all, whereas the password is about how they reach
         it. A driver who has not consented should not be asked to invest in an
         account first.

         Rendered INSTEAD of the page — same structural block the password gate
         uses, for the same reason stated below it — with the dialog on top. The
         placeholder behind it is deliberately empty of anything actionable, so
         the dialog is not merely covering a dashboard that is still there. -->
    <section v-if="requiresConsent" class="dashboard-consent-gate">
      <h2>Անհրաժեշտ է Ձեր համաձայնությունը</h2>
      <p>
        Ձեր էջը կառավարելը շարունակելու համար խնդրում ենք ծանոթանալ և հաստատել տվյալների
        օգտագործման և հրապարակման համաձայնությունը։
      </p>
    </section>

    <!-- Before the loading state, and before anything else on the page: a
         driver still holding the password we generated has one thing to do
         here, and the rest of the dashboard is not it. Rendered INSTEAD of the
         page rather than over it, so there is nothing behind to tab into and
         no dialog to dismiss — the block is structural, not a z-index. -->
    <section v-else-if="driverAuth.mustChangePassword" class="dashboard-password-gate">
      <h2>Սահմանեք Ձեր գաղտնաբառը</h2>
      <ChangePasswordForm forced />
    </section>

    <LoadingSkeleton v-else-if="loading" variant="text" :count="5" />

    <!-- The whole dashboard, replaced by the one thing a driver whose
         subscription lapsed can still do. Rendered INSTEAD of the page rather
         than over it — same reasoning as the password gate above: there is
         nothing behind to tab into and no dialog to dismiss. The API refuses
         the same driver's writes (SubscriptionActiveGuard), so this is the
         visible half of a real lock, not a suggestion.

         BEFORE `loadError`, and that order is load-bearing rather than
         stylistic. A DEACTIVATED driver's `GET /my/tow-truck` is refused with
         403 by design (`MyTowTruckService.getMine` — that refusal is the
         security boundary and stays), so `load()` always ends in `loadError`
         for exactly the driver this gate exists for. With the error branch
         first, they were shown «Պրոֆիլը բեռնել չհաջողվեց» and nothing else —
         no explanation, and no way to pay their way back on. A failed profile
         read is not news to someone we have already been told is locked out;
         `getMyStatus` answered, and its answer is the whole page for them. -->
    <section v-else-if="subscription?.locked" class="dashboard-payment-gate">
      <template v-if="paymentMoment === 'deactivated'">
        <h2>Ձեր էջն ապաակտիվացված է</h2>
        <!-- Two different people arrive here. Someone whose subscription has
             actually run out can pay their way back on, and is told so. But an
             admin can deactivate a driver whose coverage is still running —
             and telling THEM "pay and the page comes back" is a dead end:
             `createPayment` answers 409 while they are covered, so the plan
             cards below would be disabled with «Ձեր բաժանորդագրությունն ակտիվ
             է» printed above them. Nothing they could do would help. For them
             the phone number is the whole answer. -->
        <p v-if="subscription.status === 'paid'">
          Ձեր բաժանորդագրությունն ակտիվ է<template v-if="subscription.paidUntil">
            մինչև <strong>{{ formatDateLong(subscription.paidUntil) }}</strong></template>,
          սակայն էջը հանված է կայքից։ Խնդրում ենք կապ հաստատել մեզ հետ։
        </p>
        <p v-else>Վճարումը կատարելուց հետո էջը կվերականգնվի։</p>
      </template>
      <template v-else>
        <h2>Ձեր բաժանորդագրության ժամկետը սպառվել է</h2>
        <p>
          Էջի կառավարումը կրկին կբացվի վճարումը հաստատվելուց հետո։ Ձեր պրոֆիլը կայքում
          դեռ մնում է տեղում։
        </p>
      </template>
      <p class="dashboard-payment-gate__contact">
        Հարցերի դեպքում՝
        <a :href="getPhoneHref(CONTACT_PHONE)">{{ CONTACT_PHONE }}</a>
      </p>
      <!-- Hidden in the two cases where a plan card could only refuse: no
           gateway configured, and a driver who is already covered (deactivated
           for something a payment does not answer — see above). The phone
           number is the whole answer in both. -->
      <SubscriptionPayments
        v-if="subscription.paymentsEnabled && subscription.status !== 'paid'"
        :status="subscription.status"
        :paid-until="subscription.paidUntil"
        :contact-visible="subscription.contactVisible"
      />
    </section>

    <!-- Reached only by a driver who is NOT locked, so the profile failing to
         load really is the unexpected thing it says it is. -->
    <p v-else-if="loadError" class="dashboard-error">{{ loadError }}</p>

    <template v-else-if="truck">
      <p class="dashboard-hint">
        <strong>{{ truck.driverName }}</strong> · {{ truck.vehicle.brand }}
        {{ truck.vehicle.model }} · <NuxtLink :to="`/tow-trucks/${truck.slug}`">Տեսնել պրոֆիլը կայքում</NuxtLink>
      </p>

      <!-- The state of the queue, above the form rather than beside the save
           button. A driver who has something waiting needs to know it before
           they start editing again — the second save replaces the first, and
           finding that out afterwards is finding it out too late. -->
      <section v-if="profileChange?.pending" class="dashboard-review dashboard-review--pending">
        <h2 class="dashboard-review__title">Փոփոխությունները սպասում են հաստատման</h2>
        <p class="dashboard-review__text">
          Ուղարկվել է {{ formatDateNumeric(profileChange.pending.createdAt) }}։ Կայքում դեռ
          երևում է նախորդ տարբերակը — ադմինիստրատորը կստուգի և կհաստատի։
        </p>
        <ul class="dashboard-review__fields">
          <li v-for="entry in pendingFields" :key="entry.field">
            <span class="dashboard-review__field-name">{{ profileFieldLabel(entry.field) }}</span>
            <span class="dashboard-review__before">
              {{ formatProfileValue(entry.field, entry.before) }}
            </span>
            →
            <span class="dashboard-review__after">
              {{ formatProfileValue(entry.field, entry.after) }}
            </span>
          </li>
        </ul>
        <AppButton variant="outline" size="sm" :disabled="withdrawing" @click="withdrawProfileChange">
          {{ withdrawing ? 'Հետ է վերցվում…' : 'Հետ վերցնել' }}
        </AppButton>
      </section>

      <!-- Shown only when nothing is waiting: a driver who has resubmitted is
           looking at the new attempt, and the previous refusal beside it would
           read as a verdict on that. -->
      <section v-else-if="lastRejection" class="dashboard-review dashboard-review--rejected">
        <h2 class="dashboard-review__title">Վերջին փոփոխությունները չեն հաստատվել</h2>
        <p class="dashboard-review__text">{{ lastRejection.rejectionReason }}</p>
        <p class="dashboard-review__text dashboard-review__text--muted">
          Ուղղեք և կրկին ուղարկեք։
        </p>
      </section>

      <!-- First on the page, and the only section with its own colour: it is
           the one thing here a driver has to act on rather than read, and it
           has no other entry point in the app. Still collapsed like every
           other section — the plans render when it is opened.

           Hidden entirely until the backend has a payment gateway
           (`paymentsEnabled`): before then every plan card leads to a Վճարել
           that cannot go anywhere, which is worse than showing nothing. The
           same flag is what keeps the paywall and the reminder dialog off. -->
      <!-- Open from the start while the driver's number is hidden (2026-12): the
           first thing they see is why calls are not reaching them and what it
           costs to fix — the notice is inside SubscriptionPayments, next to
           the real price. Collapsed like every other section otherwise. -->
      <details
        v-if="subscription?.paymentsEnabled"
        class="dashboard-section dashboard-section--payments"
        :open="subscription.contactVisible === false"
      >
        <summary class="dashboard-summary">Վճարումներ</summary>
        <div class="dashboard-details-content">
          <p class="dashboard-hint">
            Ընտրեք ձեզ հարմար փաթեթը։ Գինը և ժամկետը որոշվում են համակարգի կողմից։
          </p>
          <SubscriptionPayments
            :status="subscription?.status"
            :paid-until="subscription?.paidUntil"
            :contact-visible="subscription?.contactVisible"
          />

          <!-- The placement, under the subscription and inside the same
               section, because it is the same question — what a driver pays
               for — and because the thing it depends on is directly above it:
               no live subscription, nothing to sell, and the sentence that says
               so points up at these very plans.

               It renders nothing at all for a deactivated listing; the block
               decides that from its own status call rather than from anything
               this page knows, so the rule holds wherever it is placed. -->
          <div class="dashboard-promotion">
            <h4 class="dashboard-promotion__title">Առաջխաղացում</h4>
            <PromotionBlock />
          </div>
        </div>
      </details>

      <!-- Then analytics: what a driver opens the dashboard to CHECK, after the
           one thing they may need to DO. -->
      <details class="dashboard-section">
        <summary class="dashboard-summary">Վիճակագրություն</summary>
        <div class="dashboard-details-content">
          <AnalyticsDashboard scope="driver" />
        </div>
      </details>

      <form class="dashboard-form" @submit.prevent="submit">
        <details class="dashboard-section">
          <summary class="dashboard-summary">Ընդհանուր տվյալներ</summary>
          <div class="dashboard-details-content">
            <AppInput
              v-model="form.driverName"
              label="Անուն Ազգանուն"
              required
              :error="errors.driverName"
            />
            <AppInput
              v-model="form.companyName"
              label="Կազմակերպության անուն (ոչ պարտադիր)"
              placeholder="Թողեք դատարկ, եթե չունեք"
            />

            <!-- Read-only, but shown: everything from registration has to be
                 visible here, and silently omitting these two would just make
                 a driver hunt for them. See UpdateMyTowTruckDto for why they
                 stay admin-only. -->
            <div class="dashboard-readonly">
              <div>
                <dt>Հիմնական հեռախոսահամար</dt>
                <dd>{{ truck.phone }}</dd>
              </div>
              <div>
                <dt>Պրոֆիլի հասցե</dt>
                <dd>/tow-trucks/{{ truck.slug }}</dd>
              </div>
              <p class="dashboard-readonly__note">
                Այս երկուսը փոխվում են միայն admin-ի միջոցով — հիմնական համարով եք մուտք
                գործում, իսկ հասցեն փոխելը կկոտրի արդեն տարածված հղումները։ Դիմեք մեզ։
              </p>
            </div>
          </div>
        </details>

        <details class="dashboard-section">
          <summary class="dashboard-summary">Կոնտակտներ</summary>
          <div class="dashboard-details-content">
            <AppInput
              v-model="secondaryPhoneModel"
              type="tel"
              label="Լրացուցիչ հեռախոս"
              placeholder="+37499000001"
              :maxlength="12"
              :error="errors.secondaryPhone"
            />
            <AppInput
              v-model="whatsappModel"
              type="tel"
              label="WhatsApp"
              placeholder="+37491000001"
              :maxlength="12"
              :error="errors.whatsapp"
            />
            <AppInput v-model="form.telegram" label="Telegram username" />
          </div>
        </details>

        <details class="dashboard-section">
          <summary class="dashboard-summary">Մեքենա</summary>
          <div class="dashboard-details-content">
            <AppInput
              v-model="form.vehicleBrand"
              label="Մակնիշ"
              required
              :error="errors.vehicleBrand"
            />
            <AppInput v-model="form.vehicleModel" label="Մոդել (ոչ պարտադիր)" />
            <AppInput
              v-model="form.vehicleYear"
              type="number"
              label="Արտադրության տարեթիվ"
              required
              :error="errors.vehicleYear"
            />
            <AppSelect
              v-model="form.vehicleType"
              :options="vehicleTypeOptions"
              label="Տեսակ"
              :error="errors.vehicleType"
            >
              <template #label-suffix>
                <AppTooltip label="Էվակուատորի տեսակների բացատրություն">
                  <span
                    v-for="hint in vehicleTypeHints"
                    :key="hint.label"
                    class="dashboard-type-hint"
                  >
                    <strong>{{ hint.label }}</strong>
                    {{ hint.description }}
                  </span>
                </AppTooltip>
              </template>
            </AppSelect>
            <!-- The band, or the exact tonnage below — never both. Same rule,
                 same resolver as registration (`usesExactCapacity`). -->
            <AppSelect
              v-if="showCapacityBand"
              v-model="form.capacity"
              :options="CAPACITY_RANGE_OPTIONS"
              label="Առավելագույն բեռնատարողություն"
              :error="errors.capacity"
            />
            <AppInput
              v-for="field in specFields"
              :key="field.key"
              v-model="form[field.key]"
              :label="`${field.label} (${field.unit})${field.required ? ' *' : ''}`"
              type="number"
              :placeholder="field.placeholder"
              :error="errors[field.key]"
            />
            <PlatformDimensionsInput
              v-model:length="form.platformLengthM"
              v-model:width="form.platformWidthM"
              :error="errors.platformDimensions"
            />

            <div class="dashboard-checks">
              <AppCheckbox v-model="form.winch" label="Ունի ճախարակ (winch, лебедка)" />
              <!-- Locked rather than hidden, same as registration: the driver
                   should see that the answer is yes, not wonder where the
                   question went. -->
              <AppCheckbox
                v-model="form.manipulator"
                label="Ունի մանիպուլյատոր"
                :disabled="isManipulatorType"
              />
              <!-- Same field, same lock rule, same wording as registration —
                   see RegistrationFormFields.vue. A tick here is a request: the
                   save is queued as a diff and a moderator approves it, which
                   is what keeps /tsanr-tehnika something a driver can ask for
                   and not something they can grant themselves. -->
              <AppCheckbox
                v-model="form.heavyEquipment"
                label="Ծանր տեխնիկայի տեղափոխում"
                :disabled="isHeavyDutyType"
              >
                <template #label-suffix>
                  <AppTooltip label="Ծանր տեխնիկայի տեղափոխման բացատրություն">
                    Նշեք սա, եթե ձեր մեքենան կարող է տեղափոխել էքսկավատոր, բուլդոզեր,
                    բեռնիչ կամ այլ ծանր տեխնիկա։ Փոփոխությունը հաստատվելուց հետո
                    կհայտնվեք նաև ծանր տեխնիկայի որոնման արդյունքներում։
                  </AppTooltip>
                </template>
              </AppCheckbox>
              <!-- Hidden for a manipulator and a transporter, same rule as
                   registration — see `asksWheelSkates`. -->
              <AppCheckbox
                v-if="showWheelSkates"
                v-model="form.wheelSkates"
                label="Առկա են անիվային ռոլիկներ"
              >
                <template #label-suffix>
                  <AppTooltip label="Անիվային ռոլիկների բացատրություն">
                    Անիվային ռոլիկներն օգտագործվում են արգելափակված կամ չպտտվող անիվներով
                    մեքենան անվտանգ հարթակ բարձրացնելու և տեղափոխելու համար։
                  </AppTooltip>
                </template>
              </AppCheckbox>
              <!-- Hidden for a manipulator and a transporter, same rule as
                   registration — see `asksDoubleDeck`. -->
              <AppCheckbox
                v-if="showDoubleDeck"
                v-model="form.doubleDeck"
                label="2-հարկանի էվակուատոր"
              >
                <template #label-suffix>
                  <AppTooltip label="2-հարկանի էվակուատորի բացատրություն">
                    Երկհարկանի հարթակով էվակուատորը կարող է միաժամանակ տեղափոխել երկու
                    մեքենա՝ մեկը վերին հարկում, մյուսը՝ ներքևում։
                  </AppTooltip>
                </template>
              </AppCheckbox>
              <!-- Hidden for a manipulator and a transporter, same rule as
                   registration — see `asksTowHitch`. -->
              <AppCheckbox
                v-if="showTowHitch"
                v-model="form.towHitch"
                label="Ունի կցորդ"
              >
                <template #label-suffix>
                  <AppTooltip label="Կցորդի բացատրություն">
                    Կցորդով էվակուատորը կարող է հարթակի վրայի մեքենայից բացի քարշակել
                    նաև երկրորդ մեքենան։
                  </AppTooltip>
                </template>
              </AppCheckbox>
            </div>
          </div>
        </details>

        <details class="dashboard-section">
          <summary class="dashboard-summary">Տարածքներ</summary>
          <div class="dashboard-details-content">
            <AppInput
              v-model="form.locationName"
              label="Որտե՞ղ եք սովորաբար կանգնում"
              placeholder="Օր.՝ Նոր Նորք"
              required
              :error="errors.locationName"
            />
            <!-- Two coverage questions, the same split registration makes and
                 for the same reason — see RegistrationFormFields.vue. -->
            <template v-if="uncapped">
              <p class="dashboard-note">{{ uncappedReason }}</p>
              <!-- Chips rather than a dropdown, same call as registration —
                   the choice decides whether a marz picker exists below it. -->
              <AppChoiceChips
                v-model="coverageMode"
                :options="coverageModeOptions"
                label="Սպասարկման տարածք"
                name="dashboard-coverage-mode"
              />
              <ServiceRegionPicker
                v-if="!form.servesAllArmenia"
                v-model="form.regionSlugs"
                :error="errors.regionSlugs || errors.citySlugs"
              />
            </template>

            <!-- The very same component the registration form uses — what a
                 driver could pick at sign-up is exactly what they can change
                 here, by construction rather than by remembering to. -->
            <ServiceAreaPicker
              v-else
              v-model:regions="form.regionSlugs"
              v-model:cities="form.citySlugs"
              :regions-error="errors.regionSlugs"
              :cities-error="errors.citySlugs"
            />

            <!-- Shown to everyone, editable by nobody. The base decides which
                 city page the truck is filed under, whether it counts as local
                 there, and which town's paid first position it is eligible for
                 — so it is an admin field. Rendered rather than hidden because
                 a driver still needs to know what it says, and because the
                 error below can be about it. -->
            <div class="dashboard-base">
              <p class="dashboard-base__label">Մեքենայի հիմնական վայրը</p>
              <p class="dashboard-base__value">{{ baseLabel || '—' }}</p>
              <p class="dashboard-note">
                Հիմնական վայրը փոխում է միայն ադմինիստրատորը։ Փոխելու համար կապվեք մեզ հետ։
              </p>
              <p v-if="errors.baseSlug" class="dashboard-base__error" role="alert">
                {{ errors.baseSlug }}
              </p>
            </div>
          </div>
        </details>

        <details class="dashboard-section">
          <summary class="dashboard-summary">Նկարագրություն</summary>
          <div class="dashboard-details-content">
            <AppInput v-model="form.description" label="Նկարագրություն" />
          </div>
        </details>

        <details class="dashboard-section">
          <summary class="dashboard-summary">Ծառայություններ</summary>
          <div class="dashboard-details-content">
            <ServiceCategoryPicker v-model="form.services" :categories="serviceCategories" mode="form" />
            <!-- Its own checkbox, same as registration — an invoice is a
                 document, not a way of paying. See `STANDALONE_SERVICES`. -->
            <div class="dashboard-standalone">
              <AppCheckbox v-model="providesInvoice" label="Տրամադրում եմ հաշիվ-ապրանքագիր">
                <template #label-suffix>
                  <AppTooltip label="Հաշիվ-ապրանքագրի բացատրություն">
                    Կազմակերպությունների պատվերների համար հաճախ պարտադիր է։ Նշեք սա, եթե
                    կարող եք տրամադրել հաշիվ-ապրանքագիր։
                  </AppTooltip>
                </template>
              </AppCheckbox>
            </div>
            <div v-if="!is247" class="dashboard-working-hours">
              <p class="dashboard-working-hours__label">Աշխատանքային ժամեր (ոչ պարտադիր)</p>
              <div class="dashboard-working-hours__grid">
                <AppInput v-model="form.workingHoursStart" type="time" label="Սկիզբ" />
                <AppInput v-model="form.workingHoursEnd" type="time" label="Ավարտ" />
              </div>
            </div>
          </div>
        </details>

        <details class="dashboard-section">
          <summary class="dashboard-summary">Գներ (ոչ պարտադիր)</summary>
          <div class="dashboard-details-content">
            <AppInput v-model="form.priceCityCallout" type="number" label="Քաղաքի ներսում (֏)" />
            <AppInput v-model="form.pricePerKm" type="number" label="1 կմ-ի գին (֏)" />
            <AppInput v-model="form.priceWaitingPerHour" type="number" label="Սպասում, ժամում (֏)" />
            <AppInput
              v-model="form.priceNightSurchargePercent"
              type="number"
              label="Գիշերային հավելավճար (%)"
            />
            <AppInput v-model="form.priceExtraLoading" type="number" label="Լրացուցիչ բարձում (֏)" />
          </div>
        </details>

        <details class="dashboard-section">
          <summary class="dashboard-summary">Նկարներ</summary>
          <div class="dashboard-details-content">
          <!-- The main photo, on its own — the same split registration asks
               for, and for the same reason: this is the one customers see on
               the listing card and in every search result, and while it was
               just "whichever of the six sorted first" a driver had no way to
               choose it. Slot 0 of the gallery IS this photo (see `gallery`). -->
          <div class="dashboard-photos">
            <h4 class="dashboard-photos__title">Գլխավոր նկար</h4>
            <p class="dashboard-photos__hint">
              Այս նկարն է երևում որոնման արդյունքներում և Ձեր քարտի վրա։
            </p>

            <div class="dashboard-images">
              <!-- No × here. A listing must keep at least one photo, and this
                   slot is what guarantees it — the way to change the first
                   thing customers see is to put a different picture in it. -->
              <div v-if="mainPhoto" class="dashboard-image-wrap">
                <img :src="photoSrc(mainPhoto)" alt="" class="dashboard-image" >
              </div>
            </div>

            <div class="dashboard-file-input">
              <label for="main-image">{{ mainPhoto ? 'Փոխարինել գլխավոր նկարը' : 'Ընտրել գլխավոր նկարը' }}</label>
              <input id="main-image" type="file" accept="image/*" @change="onMainImageChange" >
            </div>
          </div>

          <div class="dashboard-photos">
            <h4 class="dashboard-photos__title">Մնացած նկարները</h4>

            <div v-if="extraPhotos.length" class="dashboard-images">
              <div
                v-for="(photo, index) in extraPhotos"
                :key="isExistingPhoto(photo) ? 'existing-' + photo.id : 'picked-' + photo.preview"
                class="dashboard-image-wrap"
              >
                <img :src="photoSrc(photo)" alt="" class="dashboard-image" >
                <button
                  type="button"
                  class="dashboard-image-remove"
                  aria-label="Հեռացնել նկարը"
                  @click="removeExtraImage(index)"
                >
                  <AppIcon name="close" :size="14" />
                </button>
              </div>
            </div>

            <div v-if="gallery.length < MAX_GALLERY_PHOTOS" class="dashboard-file-input">
              <label for="new-images">
                Ավելացնել նկարներ (ևս {{ MAX_GALLERY_PHOTOS - gallery.length }})
              </label>
              <input
                id="new-images"
                type="file"
                accept="image/*"
                multiple
                @change="onExtraImagesChange"
              >
            </div>
            <div v-else class="dashboard-file-input">
              <label>Նկարների առավելագույն քանակը ({{ MAX_GALLERY_PHOTOS }}) լրացված է։</label>
            </div>
          </div>
          </div>
        </details>


        <p v-if="saveError" class="dashboard-error">{{ saveError }}</p>
        <!-- Never «պահպանվեց»: nothing was. Saying so would be the one message
             on this page that is actively false, and the driver would go and
             look at their public profile for a change that is not there yet. -->
        <p v-if="saveOutcome === 'queued'" class="dashboard-success">
          Ուղարկվեց հաստատման ✓ — կայքում կերևա ադմինիստրատորի հաստատումից հետո։
        </p>
        <p v-else-if="saveOutcome === 'unchanged'" class="dashboard-hint">
          Փոփոխություն չկար։
        </p>

        <AppButton type="submit" variant="success" block :disabled="saving">
          {{ saving ? 'Ուղարկվում է…' : 'Ուղարկել հաստատման' }}
        </AppButton>
      </form>

      <!-- Outside the profile <form> on purpose — this pair saves itself
           through its own endpoint, so it must not ride along with (or be
           blocked by) the main Save. Same placement reasoning as
           FreeRoutesManager below. -->
      <details class="dashboard-section dashboard-section--location" open>
        <summary class="dashboard-summary">Տեղադիրք</summary>
        <div class="dashboard-details-content">
          <p class="dashboard-hint">
            Կոորդինատներն անհրաժեշտ են, որպեսզի հաճախորդին ցույց տանք իրեն ամենամոտ գտնվող
            էվակուատորները։
          </p>

          <div class="dashboard-location">
            <dl class="dashboard-location__value">
              <dt>Կոորդինատներ</dt>
              <dd v-if="hasCoordinates">{{ currentCoordinates }}</dd>
              <dd v-else class="dashboard-location__empty">Տեղադիրքը նշված չէ</dd>
            </dl>

            <AppButton variant="outline" size="sm" @click="openCoordinatesDialog">
              {{ hasCoordinates ? 'Փոխել կոորդինատները' : 'Ավելացնել կոորդինատներ' }}
            </AppButton>
          </div>

          <!-- Only the success line lives out here. The failure message stays
               inside the dialog, next to the field that caused it and the text
               the driver would have to correct. -->
          <!-- Never «պահպանվեցին»: nothing was. The pair is moderated like
               every other public claim, so the marker above still shows the
               live one until an admin approves — and a driver told their
               location was saved would go looking for it on their profile. -->
          <p v-if="coordinatesSuccess" class="dashboard-success">
            Ուղարկվեց հաստատման ✓ — քարտեզի վրա կթարմացվի ադմինիստրատորի
            հաստատումից հետո։
          </p>
        </div>
      </details>

      <CoordinatesDialog
        v-model="coordinatesDialogOpen"
        title="Էվակուատորի տեղադիրքի կոորդինատներ"
        :initial-value="currentCoordinates"
        :saving="savingCoordinates"
        :error="coordinatesError"
        @save="saveCoordinates"
      />

      <details class="dashboard-section dashboard-section--routes">
        <summary class="dashboard-summary">Ազատ երթուղիներ</summary>
        <div class="dashboard-details-content">
          <p class="dashboard-hint">
            Մեկնում եք ինչ-որ ուղղությամբ դատարկ։ Հրապարակեք երթուղին, և հաճախորդները, ովքեր շարժվում
            են նույն ուղղությամբ, կկարողանան կապվել ձեզ հետ։
          </p>
          <FreeRoutesManager :vehicle-type="truck.vehicle.type" />
        </div>
      </details>

      <!-- Collapsed and last: changing a password is rare, and this is the one
           section a driver comes to the dashboard for by name rather than by
           scrolling. Same component as the forced gate above — see
           ChangePasswordForm for why it is not two implementations. -->
      <details class="dashboard-section dashboard-section--password">
        <summary class="dashboard-summary">Գաղտնաբառ</summary>
        <div class="dashboard-details-content">
          <ChangePasswordForm />
        </div>
      </details>
    </template>

    <!-- Outside the `v-if` chain above, so it renders over whichever branch is
         showing. `mandatory`, unlike the registration page's copy: cancelling
         here signs the driver out, so a stray backdrop click must not be able
         to trigger it. -->
    <!-- Outside the `v-if` chain, like the consent dialog below: it belongs to
         whichever branch is showing. Dismissible, unlike that one — the
         subscription has not lapsed yet, and a driver in this window is still
         free to work. -->
    <AppModal v-model="paymentReminderOpen" :title="paymentMoment ? PAYMENT_MOMENT_TITLE[paymentMoment] : ''">
      <div class="dashboard-payment-reminder">
        <!-- The number first, before the explanation: whatever the message
             says, "who do I call about this" is the question a driver reading
             it actually has. -->
        <p class="dashboard-payment-reminder__contact">
          <AppIcon name="phone" :size="16" />
          <a :href="getPhoneHref(CONTACT_PHONE)">{{ CONTACT_PHONE }}</a>
        </p>

        <template v-if="paymentMoment === 'deactivated'">
          <p>
            Դուք չեք կատարել վճարումը, և Ձեր էջն ապաակտիվացվել է կայքից։
          </p>
          <p>Խնդրում ենք կատարել վճարումը՝ էջը վերականգնելու համար։</p>
        </template>

        <template v-else-if="paymentMoment === 'overdue'">
          <p v-if="subscription?.paidUntil">
            Ձեր վճարման օրը՝ <strong>{{ formatDateLong(subscription.paidUntil) }}</strong> — արդեն
            անցել է։
          </p>
          <p>Խնդրում ենք վճարել։ Հակառակ դեպքում Ձեր պրոֆիլը կհանվի կայքից։</p>
        </template>

        <template v-else>
          <p v-if="subscription?.paidUntil">
            Ձեր վճարման օրը՝ <strong>{{ formatDateLong(subscription.paidUntil) }}</strong>։
            <!-- `daysLeft` is floored, so the last day of a subscription reads
                 as 0 while there are still hours on it. «Մնացել է 0 օր»
                 contradicts itself — either the time is up or it is not — so
                 the final day says so in words instead of counting to zero. -->
            <template v-if="subscription.daysLeft > 0">
              Մնացել է {{ subscription.daysLeft }} օր։
            </template>
            <template v-else>Այսօր վերջին օրն է։</template>
          </p>
          <p>
            Խնդրում ենք վճարել մինչև այդ օրը։ Հակառակ դեպքում Ձեր էջի կառավարումը կկասեցվի,
            և կկարողանաք միայն վճարել։
          </p>
        </template>

        <!-- Dismissible in every state, including the locked ones: what is
             behind it is already nothing but the payment block, so trapping a
             driver in a dialog would stop them reaching the very thing it is
             telling them to do. -->
        <AppButton block @click="paymentReminderOpen = false">Հասկացա</AppButton>
      </div>
    </AppModal>

    <PrivacyConsentDialog
      v-model="requiresConsent"
      mandatory
      :submitting="consentSubmitting"
      :error="consentError"
      @confirm="onConsentConfirmed"
      @cancel="onConsentCancelled"
    />
  </div>
</template>

<style scoped lang="scss">
.dashboard-page {
  padding-top: var(--space-6);
  padding-bottom: var(--space-8);
  /* The edit form reads best in a narrow column, but charts and the six
     overview cards need room — so the page is wide and the form is capped
     instead (see .dashboard-form / .dashboard-section--routes below). */
  max-width: 960px;
}

.dashboard-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-4);
}

.dashboard-hint {
  color: var(--color-text-secondary);
  margin-bottom: var(--space-5);
}

.dashboard-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  max-width: 640px;
  margin-top: var(--space-4);
}

.dashboard-section {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  box-shadow: var(--shadow-sm);
  transition: box-shadow var(--transition);

  &:hover {
    box-shadow: var(--shadow-md);
  }

  &[open] .dashboard-summary {
    border-bottom: 1px solid var(--color-border);
    margin-bottom: var(--space-4);
  }
}

.dashboard-summary {
  font-weight: 600;
  font-size: 1.1rem;
  padding: var(--space-4);
  cursor: pointer;
  user-select: none;
  list-style: none; /* Hide default arrow */
  display: flex;
  align-items: center;
  justify-content: space-between;

  &::-webkit-details-marker {
    display: none;
  }

  &::after {
    content: '';
    display: inline-block;
    width: 24px;
    height: 24px;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23333' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: center;
    transition: transform 0.3s ease;
  }
}

details[open] .dashboard-summary::after {
  transform: rotate(180deg);
}

.dashboard-details-content {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: 0 var(--space-4) var(--space-4);
}

.dashboard-checks {
  display: flex;
  flex-direction: column;
}

/* Tooltip body listing every vehicle type — same content as the register form */
.dashboard-type-hint {
  display: block;

  & + & {
    margin-top: var(--space-2);
  }

  strong {
    display: block;
  }
}

/* Fields a driver can see but not edit (main phone, profile URL) */
.dashboard-readonly {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg);

  dt {
    font-size: 0.78rem;
    color: var(--color-text-secondary);
    margin-bottom: 2px;
  }

  dd {
    margin: 0;
    font-weight: 600;
    word-break: break-all;
  }

  &__note {
    margin: 0;
    font-size: 0.82rem;
    line-height: 1.5;
    color: var(--color-text-secondary);
  }
}

/* The one section that is not the same white card as the rest.
   Accent (the brand gold, --color-accent) rather than success/danger, which
   would claim a state this block does not have — nothing here is finished or
   wrong, it is simply the thing to act on. Tint + border rather than a solid
   fill, matching .dashboard-review--pending below: a full accent block behind
   this much text fails contrast, and the plan cards inside stay white so they
   still read as the clickable layer.
   Full width, not the form's 640px column: it sits above the analytics block,
   and a narrow card followed by a wide one reads as a mistake. */
.dashboard-section--payments {
  margin-bottom: var(--space-4);
  background: rgba(246, 168, 33, 0.1);
  border-color: rgba(246, 168, 33, 0.45);

  .dashboard-summary {
    color: var(--color-primary);
  }

  &[open] .dashboard-summary {
    border-bottom-color: rgba(246, 168, 33, 0.35);
  }

  .dashboard-hint {
    margin-bottom: var(--space-3);
  }
}

.dashboard-section--routes {
  margin-top: var(--space-4);
  max-width: 640px;

  .dashboard-hint {
    margin-bottom: 0;
  }
}

/* Same column as the form, the routes block and the location block, so the
   stack reads as one width rather than four. */
.dashboard-section--password {
  margin-top: var(--space-4);
  max-width: 640px;
}

/* The forced first password change. Narrower than the dashboard it replaces —
   at this point the page holds one form and nothing else, and the full 960px
   column would leave three short fields adrift in it. */
.dashboard-password-gate {
  max-width: 480px;
  margin-top: var(--space-5);
  padding: var(--space-6);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  box-shadow: var(--shadow-sm);

  h2 {
    margin: 0 0 var(--space-4);
    font-size: 1.2rem;
  }
}

/* The lock a lapsed or deactivated driver meets instead of the dashboard.
 *
 * Same card as the two gates above it, deliberately: all three replace the page
 * with one short explanation, and a driver who hits two of them in a row should
 * not feel like they changed apps. Wider than 480px because this one can carry
 * the payment block, which needs room for two plan cards side by side. */
.dashboard-payment-gate {
  max-width: 640px;
  margin-top: var(--space-5);
  padding: var(--space-6);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  box-shadow: var(--shadow-sm);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);

  h2 {
    margin: 0;
    font-size: 1.2rem;
  }

  p {
    margin: 0;
    color: var(--color-text-secondary);
    line-height: 1.6;
  }

  &__contact {
    font-weight: 600;

    a {
      color: var(--color-primary);
    }
  }
}

/* What sits behind the mandatory consent dialog.
 *
 * Same card as the password gate, but deliberately containing nothing to do:
 * the action is in the dialog on top of it. It exists so the page is not blank
 * behind a modal (which reads as a broken load) and so a driver who somehow
 * dismisses the dialog still sees why they are stuck rather than an empty
 * dashboard. */
.dashboard-consent-gate {
  max-width: 480px;
  margin-top: var(--space-5);
  padding: var(--space-6);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  box-shadow: var(--shadow-sm);

  h2 {
    margin: 0 0 var(--space-3);
    font-size: 1.2rem;
  }

  p {
    margin: 0;
    color: var(--color-text-secondary);
    line-height: 1.6;
  }
}

/* Base parking coordinates — same column width as the form and the routes
   block, so the three read as one stack rather than three widths. */
.dashboard-section--location {
  margin-top: var(--space-4);
  max-width: 640px;

  .dashboard-hint {
    margin-bottom: 0;
  }
}

.dashboard-location {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg);

  /* The value and its button sit side by side once there is room; on a phone
     the button drops below and goes full width rather than being squeezed
     next to a coordinate pair that already fills the line. */
  flex-direction: column;
  align-items: stretch;

  @media (min-width: 480px) {
    flex-direction: row;
    align-items: center;
  }

  &__value {
    margin: 0;
    min-width: 0;

    dt {
      font-size: 0.78rem;
      color: var(--color-text-secondary);
      margin-bottom: 2px;
    }

    dd {
      margin: 0;
      font-weight: 600;
      word-break: break-word;

      /* Muted and lighter, not red: having no coordinates yet is the normal
         state for every driver approved before this existed, not a mistake
         they made. */
      &.dashboard-location__empty {
        color: var(--color-text-muted);
        font-weight: 500;
      }
    }
  }
}

.dashboard-standalone {
  margin-top: var(--space-4);
}

.dashboard-note {
  margin: 0 0 var(--space-3);
  font-size: 0.9rem;
  color: var(--color-text-muted);
}

/* The base, shown but not editable — see the template comment. */
.dashboard-base {
  margin-top: var(--space-4);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  background: var(--color-surface-alt, rgba(16, 30, 46, 0.04));

  &__label {
    margin: 0;
    font-size: 0.9rem;
    color: var(--color-text-muted);
  }

  &__value {
    margin: 0 0 var(--space-2);
    font-weight: 700;
  }

  &__error {
    margin: 0;
    font-size: 0.9rem;
    color: var(--color-danger, #c53030);
  }

  .dashboard-note {
    margin-bottom: 0;
  }
}

.dashboard-working-hours {
  &__label {
    font-size: 0.9rem;
    font-weight: 600;
    margin: 0 0 var(--space-2);
  }

  &__grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-3);
    max-width: 360px;
  }
}

.dashboard-error {
  color: var(--color-danger);
}

.dashboard-success {
  color: var(--color-success);
}

/* The two halves of the gallery — the main photo, then the rest. Separated by
   a rule rather than by a card each: they are one question asked twice, and a
   second border inside an already-open accordion would read as two sections of
   the form. */
/* Divided from the plans above it by a rule, not by a card: one section, two
   things to buy. */
.dashboard-promotion {
  margin-top: var(--space-5);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-border);

  &__title {
    margin: 0 0 var(--space-3);
    font-size: 1rem;
  }
}

.dashboard-photos {
  & + & {
    margin-top: var(--space-4);
    padding-top: var(--space-4);
    border-top: 1px solid var(--color-border);
  }

  &__title {
    margin: 0 0 var(--space-1);
    font-size: 0.95rem;
  }

  &__hint {
    margin: 0 0 var(--space-3);
    font-size: 0.85rem;
    color: var(--color-text-secondary);
  }
}

.dashboard-images {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}

.dashboard-image-wrap {
  position: relative;
  width: 96px;
}

.dashboard-image {
  display: block;
  width: 96px;
  height: 96px;
  object-fit: cover;
  border-radius: var(--radius-md, 10px);
  border: 1px solid var(--color-border, rgba(0, 0, 0, 0.08));
}

.dashboard-image-remove {
  position: absolute;
  top: -6px;
  right: -6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: 2px solid var(--color-surface);
  border-radius: 50%;
  background: var(--color-danger);
  color: #fff;
  cursor: pointer;
  box-shadow: var(--shadow-sm);
  transition: background var(--transition);

  &:hover {
    background: #c0392b;
  }
}

.dashboard-file-input {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  
  label {
    font-size: 0.9rem;
    font-weight: 600;
  }
}

/* The moderation banner. Two variants of one block rather than two blocks: they
   occupy the same slot, say the same kind of thing about the same queue, and
   are mutually exclusive by construction (see getStatusForDriver). */
.dashboard-review {
  border-radius: var(--radius-lg);
  padding: var(--space-4);
  margin-bottom: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  align-items: flex-start;

  &--pending {
    background: rgba(240, 173, 78, 0.12);
    border: 1px solid rgba(240, 173, 78, 0.4);
  }

  &--rejected {
    background: rgba(217, 83, 79, 0.1);
    border: 1px solid rgba(217, 83, 79, 0.35);
  }

  &__title {
    margin: 0;
    font-size: 1.05rem;
  }

  &__text {
    margin: 0;
    font-size: 0.9rem;
    line-height: 1.6;

    &--muted {
      color: var(--color-text-muted);
    }
  }

  &__fields {
    margin: 0;
    padding-left: var(--space-4);
    font-size: 0.88rem;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  &__field-name {
    font-weight: 600;

    &::after {
      content: ':';
      margin-right: 4px;
    }
  }

  &__before {
    color: var(--color-text-muted);
    text-decoration: line-through;
  }

  &__after {
    font-weight: 600;
  }
}
</style>
