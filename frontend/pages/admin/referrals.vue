<script setup lang="ts">
import { SITE_NAME } from '~/constants/site'
import { isApiEnabled, referralsRepository } from '~/repositories'
import { useAdminAuthStore } from '~/stores/adminAuth'
import type { ReferralBalance, ReferralRole, ReferralSource, ReferralsResponse, ReferralStatus } from '~/types/referral'
import { extractErrorMessage } from '~/utils/errors'
import { formatPrice } from '~/utils/formatPrice'

useSeoMetaData({
  title: `Փոխանցված պատվերներ | ${SITE_NAME}`,
  description: 'Ներքին էջ',
  path: '/admin',
  noindex: true,
})

const SEARCH_DEBOUNCE_MS = 300

const apiEnabled = isApiEnabled()
const adminAuth = useAdminAuthStore()

const status = ref<ReferralStatus | ''>('unpaid')
const source = ref<ReferralSource | ''>('')
const role = ref<ReferralRole | ''>('')

const ROLE_OPTIONS = [
  { value: '', label: 'Երկուսն էլ' },
  { value: 'executor', label: 'Մենք ենք փոխանցել նրան' },
  { value: 'referrer', label: 'Նա է ուղարկել մեզ' },
]

const SOURCE_OPTIONS = [
  { value: '', label: 'Բոլոր աղբյուրները' },
  { value: 'ADMIN', label: 'Ադմինից' },
  { value: 'SITE', label: 'Կայքից' },
  { value: 'DRIVER', label: 'Վարորդից' },
]
const search = ref('')
const result = ref<ReferralsResponse | null>(null)
const balances = ref<ReferralBalance[]>([])
const loading = ref(false)
const loadError = ref('')

const statusOptions = computed(() => {
  const summary = result.value?.summary
  return [
    { value: 'no-amount', label: `Գումար չկա${summary ? ` · ${summary.noAmount}` : ''}` },
    { value: 'unpaid', label: `Չփակված${summary ? ` · ${summary.unpaidCount}` : ''}` },
    { value: 'paid', label: 'Փակված' },
    { value: '', label: 'Բոլորը' },
  ]
})

const currentQuery = () => ({
  ...(status.value ? { status: status.value } : {}),
  ...(source.value ? { source: source.value } : {}),
  ...(search.value.trim() ? { search: search.value.trim(), ...(role.value ? { role: role.value } : {}) } : {}),
})

const exporting = ref(false)
const exportError = ref('')

async function downloadReport(): Promise<void> {
  exporting.value = true
  exportError.value = ''
  try {
    const url = URL.createObjectURL(await referralsRepository.exportCsv(currentQuery()))
    const link = document.createElement('a')
    link.href = url
    link.download = 'uxxordumner.csv'
    link.click()
    URL.revokeObjectURL(url)
  } catch (error) {
    exportError.value = extractErrorMessage(error, 'Հաշվետվությունը ներբեռնել չհաջողվեց։')
  } finally {
    exporting.value = false
  }
}

let requestId = 0
async function load(): Promise<void> {
  if (!apiEnabled || !adminAuth.isLoggedIn) return
  const current = ++requestId
  loading.value = true
  loadError.value = ''
  try {
    const [response, accounts] = await Promise.all([
      referralsRepository.list(currentQuery()),
      referralsRepository.balances(),
    ])
    if (current === requestId) {
      result.value = response
      balances.value = accounts
    }
  } catch (error) {
    if (current === requestId) loadError.value = extractErrorMessage(error, 'Ցուցակը բեռնել չհաջողվեց։')
  } finally {
    if (current === requestId) loading.value = false
  }
}

/** The driver picked from the cards — his rows are then drawn from his side */
const selected = ref<ReferralBalance | null>(null)
const focusTowTruckId = computed(() => selected.value?.towTruckId ?? null)

/** A driver's card opens his jobs, both sides; pressing it again goes back to everyone */
function openDriver(balance: ReferralBalance): void {
  status.value = ''
  source.value = ''
  role.value = ''
  if (selected.value?.towTruckId === balance.towTruckId) {
    selected.value = null
    search.value = ''
    return
  }
  selected.value = balance
  search.value = balance.phone
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (value) => {
  // Typing anything but the picked driver's phone lets go of him
  if (selected.value && value.trim() !== selected.value.phone) selected.value = null
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => void load(), SEARCH_DEBOUNCE_MS)
})
watch([status, source, role], () => void load())
watch(
  () => adminAuth.isLoggedIn,
  (loggedIn) => {
    if (loggedIn) void load()
  },
)

onMounted(() => void load())
onBeforeUnmount(() => clearTimeout(searchTimer))
</script>

<template>
  <div class="container referrals-page">
    <EmptyState v-if="!apiEnabled" title="Backend API-ն միացված չէ" icon="info" />
    <EmptyState
      v-else-if="!adminAuth.isLoggedIn"
      title="Մուտք գործեք"
      description="Այս էջը հասանելի է միայն ադմինիստրատորին։ Բացեք ադմին վահանակը և մուտք գործեք։"
      icon="info"
    />

    <template v-else>
      <header class="referrals-page__header">
        <h1>Փոխանցված պատվերներ</h1>
        <nav class="referrals-page__nav">
          <NuxtLink to="/admin/drivers">Վարորդներ</NuxtLink>
          <NuxtLink to="/admin">← Ադմին վահանակ</NuxtLink>
        </nav>
      </header>

      <div v-if="result" class="referrals-page__totals">
        <div class="referrals-page__total">
          <span>Վարորդների պարտքը մեզ</span>
          <strong>{{ formatPrice(result.summary.unpaidTotal) }}</strong>
        </div>
        <div class="referrals-page__total">
          <span>Մեր պարտքը փոխանցող վարորդներին</span>
          <strong>{{ formatPrice(result.summary.sharesOwed) }}</strong>
        </div>
        <div class="referrals-page__total">
          <span>Գումարը չլրացված</span>
          <strong>{{ result.summary.noAmount }}</strong>
        </div>
      </div>

      <section v-if="balances.length" class="referrals-page__balances">
        <h2>Վարորդներ, որոնք մեզ պատվեր են ուղարկում</h2>
        <div class="referrals-page__balance-strip">
          <ReferralBalanceCard
            v-for="b in balances"
            :key="b.towTruckId"
            :balance="b"
            :selected="b.towTruckId === focusTowTruckId"
            @open="openDriver(b)"
          />
        </div>
      </section>

      <section class="referrals-page__filters">
        <AppChoiceChips v-model="status" :options="statusOptions" name="referral-status" />
        <AppChoiceChips v-model="source" :options="SOURCE_OPTIONS" name="referral-source-filter" />
        <AppInput v-model="search" placeholder="Վարորդի անուն կամ հեռախոս" class="referrals-page__search" />
        <AppButton variant="outline" :disabled="exporting || !result?.items.length" @click="downloadReport">
          {{ exporting ? 'Ներբեռնվում է…' : 'Ներբեռնել հաշվետվություն' }}
        </AppButton>
      </section>
      <div v-if="search.trim()" class="referrals-page__role">
        <span>Այս վարորդի՝</span>
        <AppChoiceChips v-model="role" :options="ROLE_OPTIONS" name="referral-role" />
      </div>
      <p v-if="exportError" class="referrals-page__error" role="alert">{{ exportError }}</p>

      <p v-if="loadError" class="referrals-page__error" role="alert">{{ loadError }}</p>
      <LoadingSkeleton v-if="loading && !result" variant="text" :count="4" />
      <EmptyState v-else-if="result && result.items.length === 0" title="Փոխանցված պատվեր չկա" icon="truck" />
      <div v-else-if="result" class="referrals-page__list" :class="{ 'referrals-page__list--stale': loading }">
        <ReferralRow
          v-for="referral in result.items"
          :key="referral.id"
          :referral="referral"
          :focus-tow-truck-id="focusTowTruckId"
          @changed="load"
        />
      </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
.referrals-page {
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

  &__totals {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }

  &__total {
    display: flex;
    flex-direction: column;
    min-width: 200px;
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    background: var(--color-surface);

    span {
      color: var(--color-text-secondary);
      font-size: 0.85rem;
    }

    strong {
      font-size: 1.4rem;
    }
  }

  &__balances {
    margin-bottom: var(--space-4);

    h2 {
      margin: 0 0 var(--space-2);
      font-size: 1.1rem;
    }
  }

  &__balance-strip {
    display: flex;
    gap: var(--space-3);
    overflow-x: auto;
    padding-bottom: var(--space-2);
    scroll-snap-type: x proximity;

    > * {
      flex: 0 0 260px;
      scroll-snap-align: start;
    }
  }

  &__filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin-bottom: var(--space-3);
  }

  &__role {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-3);

    span {
      color: var(--color-text-secondary);
    }
  }

  &__search {
    flex: 1;
    min-width: 220px;
  }

  &__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    transition: opacity 0.15s;

    &--stale {
      opacity: 0.6;
    }
  }

  &__error {
    color: var(--color-danger);
  }
}
</style>
