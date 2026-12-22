<script setup lang="ts">
import { SITE_NAME } from '~/constants/site'
import { CAPACITY_RANGE_OPTIONS, VEHICLE_TYPE_OPTIONS } from '~/constants/vehicles'
import { adminDriversRepository, isApiEnabled } from '~/repositories'
import { useAdminAuthStore } from '~/stores/adminAuth'
import type { AdminDriver, AdminDriversResponse } from '~/types/adminDriver'
import {
  EMPTY_ADMIN_DRIVER_FILTERS,
  toAdminDriversQuery,
  type AdminDriverFilterState,
} from '~/utils/adminDriverFilters'
import { extractErrorMessage } from '~/utils/errors'
import { buildCityOptions, buildRegionOptions } from '~/utils/geography'

useSeoMetaData({
  title: `Վարորդներ | ${SITE_NAME}`,
  description: 'Ներքին էջ',
  path: '/admin',
  noindex: true,
})

const SEARCH_DEBOUNCE_MS = 300

const apiEnabled = isApiEnabled()
const adminAuth = useAdminAuthStore()

const route = useRoute()
// `?search=` is how the operator's Telegram card-call notice opens this list on one driver.
const filters = reactive<AdminDriverFilterState>({
  ...EMPTY_ADMIN_DRIVER_FILTERS,
  vehicleTypes: [...EMPTY_ADMIN_DRIVER_FILTERS.vehicleTypes],
  search: typeof route.query.search === 'string' ? route.query.search : '',
})
const result = ref<AdminDriversResponse | null>(null)
const loading = ref(false)
const loadError = ref('')

const regionOptions = buildRegionOptions()
/** '' first, so a chosen band can be taken back from the select itself */
const capacityOptions = [
  { value: '', label: 'Ցանկացած տոննաժ' },
  ...CAPACITY_RANGE_OPTIONS.map(({ value, label }) => ({ value, label })),
]
const placeOptions = computed(() => buildCityOptions(filters.region))
const contactOptions = computed(() => {
  const counts = result.value?.counts
  const suffix = (count?: number) => (count === undefined ? '' : ` · ${count}`)
  return [
    { value: '', label: `Բոլորը${suffix(counts?.all)}` },
    { value: 'visible', label: `Համարը երևում է${suffix(counts?.visible)}` },
    { value: 'hidden', label: `Համարը թաքցված է${suffix(counts?.hidden)}` },
  ]
})

let requestId = 0
async function load(): Promise<void> {
  if (!apiEnabled || !adminAuth.isLoggedIn) return
  const current = ++requestId
  loading.value = true
  loadError.value = ''
  try {
    const response = await adminDriversRepository.list(toAdminDriversQuery(filters))
    if (current === requestId) result.value = response
  } catch (error) {
    if (current === requestId) loadError.value = extractErrorMessage(error, 'Ցուցակը բեռնել չհաջողվեց։')
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch(
  () => filters.region,
  () => {
    filters.place = ''
  },
)

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(
  () => filters.search,
  () => {
    clearTimeout(searchTimer)
    searchTimer = setTimeout(() => void load(), SEARCH_DEBOUNCE_MS)
  },
)
watch(
  () => [
    filters.region,
    filters.place,
    filters.vehicleTypes,
    filters.capacity,
    filters.contact,
    filters.works24,
    filters.partner,
    filters.wheelSkates,
  ],
  () => void load(),
)
watch(
  () => adminAuth.isLoggedIn,
  (loggedIn) => {
    if (loggedIn) void load()
  },
)

/** The list arrives based-here first; with any such driver it reads as two lists */
const driverGroups = computed(() => {
  const items = result.value?.items ?? []
  const based = items.filter((driver) => driver.basedHere)
  if (based.length === 0) return [{ key: 'all', title: '', drivers: items }]
  return [
    { key: 'based', title: `Հիմնական տարածքը այստեղ է · ${based.length}`, drivers: based },
    {
      key: 'covering',
      title: `Սպասարկում են նաև այստեղ · ${items.length - based.length}`,
      drivers: items.filter((driver) => !driver.basedHere),
    },
  ].filter((group) => group.drivers.length > 0)
})

const referTarget = ref<AdminDriver | null>(null)

function closeReferral(recorded: boolean): void {
  referTarget.value = null
  if (recorded) void load()
}

function resetFilters(): void {
  Object.assign(filters, EMPTY_ADMIN_DRIVER_FILTERS, { vehicleTypes: [...EMPTY_ADMIN_DRIVER_FILTERS.vehicleTypes] })
}

/** A new array each time, so the watcher above sees the change; none ticked = every type */
function toggleVehicleType(type: string, on: boolean): void {
  filters.vehicleTypes = on
    ? VEHICLE_TYPE_OPTIONS.map((option) => option.value).filter((value) => value === type || filters.vehicleTypes.includes(value))
    : filters.vehicleTypes.filter((value) => value !== type)
}

onMounted(() => void load())
onBeforeUnmount(() => clearTimeout(searchTimer))
</script>

<template>
  <div class="container drivers-page">
    <EmptyState
      v-if="!apiEnabled"
      title="Backend API-ն միացված չէ"
      description="NUXT_PUBLIC_API_BASE_URL փոփոխականը դատարկ է։"
      icon="info"
    />
    <EmptyState
      v-else-if="!adminAuth.isLoggedIn"
      title="Մուտք գործեք"
      description="Այս էջը հասանելի է միայն ադմինիստրատորին։ Բացեք ադմին վահանակը և մուտք գործեք։"
      icon="info"
    />

    <template v-else>
      <header class="drivers-page__header">
        <h1>Վարորդներ</h1>
        <nav class="drivers-page__nav">
          <NuxtLink to="/admin/nearest">Մոտակա վարորդներ</NuxtLink>
          <NuxtLink to="/admin/referrals">Փոխանցված պատվերներ</NuxtLink>
          <NuxtLink to="/admin">← Ադմին վահանակ</NuxtLink>
        </nav>
      </header>
      <p class="drivers-page__note">
        Միայն տոկոսով աշխատող վարորդները։ «Միայն ամսական վճարով» աշխատողները այստեղ չեն երևում՝
        փոխել կարելի է <NuxtLink to="/admin">ադմին վահանակում</NuxtLink>։
      </p>

      <section class="drivers-page__filters">
        <AppInput v-model="filters.search" placeholder="Անուն կամ հեռախոս" class="drivers-page__search" />
        <AppSelect v-model="filters.region" :options="regionOptions" placeholder="Ամբողջ Հայաստանը" />
        <AppSelect
          v-model="filters.place"
          :options="placeOptions"
          :placeholder="filters.region ? 'Ամբողջ տարածքը' : 'Նախ ընտրեք մարզը'"
          :disabled="!filters.region"
        />
        <AppSelect v-model="filters.capacity" :options="capacityOptions" placeholder="Ցանկացած տոննաժ" />
      </section>

      <section class="drivers-page__types" aria-label="Տեսակը">
        <span class="drivers-page__types-label">Տեսակը՝</span>
        <AppCheckbox
          v-for="option in VEHICLE_TYPE_OPTIONS"
          :key="option.value"
          :model-value="filters.vehicleTypes.includes(option.value)"
          :label="option.label"
          @update:model-value="toggleVehicleType(option.value, $event)"
        />
        <small v-if="filters.vehicleTypes.length === 0" class="drivers-page__types-hint">բոլոր տեսակները</small>
      </section>

      <section class="drivers-page__toggles">
        <AppChoiceChips v-model="filters.contact" :options="contactOptions" name="driver-contact" />
        <AppCheckbox v-model="filters.works24" label="24/7" />
        <AppCheckbox v-model="filters.partner" label="Մեր վարորդ" />
        <AppCheckbox v-model="filters.wheelSkates" label="Անիվային ռոլիկներ" />
        <AppButton variant="ghost" size="sm" @click="resetFilters">Մաքրել ֆիլտրերը</AppButton>
      </section>

      <p v-if="loadError" class="drivers-page__error" role="alert">{{ loadError }}</p>
      <LoadingSkeleton v-if="loading && !result" variant="text" :count="4" />
      <EmptyState
        v-else-if="result && result.items.length === 0"
        title="Այս ֆիլտրերով վարորդ չկա"
        icon="truck"
      />
      <template v-else-if="result">
        <p v-if="result.truncated" class="drivers-page__hint">
          Ցույց է տրված առաջին {{ result.items.length }}-ը. նեղացրեք ֆիլտրերը։
        </p>
        <section v-for="group in driverGroups" :key="group.key" class="drivers-page__group">
          <h2 v-if="group.title" class="drivers-page__group-title">{{ group.title }}</h2>
          <div class="drivers-page__grid" :class="{ 'drivers-page__grid--stale': loading }">
            <AdminDriverCard
              v-for="driver in group.drivers"
              :key="driver.id"
              :driver="driver"
              @refer="referTarget = driver"
            />
          </div>
        </section>
      </template>
    </template>

    <ReferralDialog
      :driver="referTarget"
      :initial-region="filters.region"
      :initial-place="filters.place"
      @close="closeReferral"
    />
  </div>
</template>

<style scoped lang="scss">
.drivers-page {
  padding-block: var(--space-6);

  &__header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--space-3);
    margin-bottom: var(--space-4);

    h1 {
      margin: 0;
    }
  }

  &__nav {
    display: flex;
    gap: var(--space-4);
  }

  &__note {
    margin: calc(-1 * var(--space-2)) 0 var(--space-4);
    font-size: 0.875rem;
    color: var(--color-text-secondary);
  }

  &__filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: var(--space-2);
    margin-bottom: var(--space-3);
  }

  &__types {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    margin-bottom: var(--space-3);
  }

  &__types-label {
    color: var(--color-text-secondary);
    font-size: 0.9rem;
  }

  &__types-hint {
    color: var(--color-text-secondary);
  }

  &__toggles {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }

  &__group + &__group {
    margin-top: var(--space-5);
  }

  &__group-title {
    margin: 0 0 var(--space-2);
    font-size: 1rem;
    color: var(--color-text-secondary);
  }

  &__grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: var(--space-2);
    transition: opacity 0.15s;

    &--stale {
      opacity: 0.6;
    }
  }

  &__hint {
    color: var(--color-text-secondary);
  }

  &__error {
    color: var(--color-danger);
  }
}
</style>
