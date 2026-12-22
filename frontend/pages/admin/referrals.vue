<script setup lang="ts">
import { SITE_NAME } from '~/constants/site'
import { isApiEnabled, referralsRepository } from '~/repositories'
import { useAdminAuthStore } from '~/stores/adminAuth'
import type {
  ReferralBalance,
  ReferralPeriodDays,
  ReferralRole,
  ReferralSettleSide,
  ReferralSource,
  ReferralsResponse,
  ReferralStatus,
} from '~/types/referral'
import { extractErrorMessage } from '~/utils/errors'
import { formatPrice } from '~/utils/formatPrice'
import { searchedDriver } from '~/utils/referralReport'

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

/**
 * «How much did I work» (2026-12-19): today, the last 7 or 30 Armenia days, or
 * all time. Narrows the numbers at the top and the list; the driver cards keep
 * their whole account, since a debt does not shrink with the window.
 */
const days = ref<'' | `${ReferralPeriodDays}`>('')
const PERIOD_OPTIONS = [
  { value: '1', label: 'Այսօր' },
  { value: '7', label: '7 օր' },
  { value: '30', label: '30 օր' },
  { value: '', label: 'Ամբողջը' },
]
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
/** Drivers we handed jobs to who still owe us (2026-12-19) — the other direction of the cards above */
const debtors = ref<ReferralBalance[]>([])
const debtorsTotal = computed(() => debtors.value.reduce((sum, d) => sum + d.owesUs, 0))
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
  ...(days.value ? { days: Number(days.value) as ReferralPeriodDays } : {}),
  ...(status.value ? { status: status.value } : {}),
  ...(source.value ? { source: source.value } : {}),
  ...(search.value.trim() ? { search: search.value.trim(), ...(role.value ? { role: role.value } : {}) } : {}),
})

const reportOpen = ref(false)

/*
 * «Archive the ones with no amount» (2026-12-15): old jobs nobody will ever
 * price, set aside in one click so the queue starts from zero. They stay in
 * the database and in each driver's own counts; only these lists, the counters
 * and the report leave them out. Jobs WITH an amount are never archived.
 */
const archiving = ref(false)
const archiveNote = ref('')

async function archiveWithoutAmount(): Promise<void> {
  if (archiving.value) return
  const ok = await confirmDialog({
    title: 'Արխիվացնե՞լ գումար չունեցող պատվերները',
    message:
      'Բոլոր այն փոխանցված պատվերները, որոնց գումարը չի լրացվել (ոչ միայն այս ֆիլտրով երևացողները), ' +
      'կհանվեն այս ցանկերից և հաշվարկներից։ Բազայում կմնան, վարորդների վիճակագրությունը չի փոխվի։ ' +
      'Գումար ունեցողներին չի դիպչի։',
    confirmLabel: 'Արխիվացնել',
    cancelLabel: 'Ոչ',
  })
  if (!ok) return
  archiving.value = true
  archiveNote.value = ''
  try {
    const { archived } = await referralsRepository.archiveWithoutAmount()
    archiveNote.value = `Արխիվացվեց ${archived} պատվեր։`
    await load()
  } catch (error) {
    archiveNote.value = extractErrorMessage(error)
  } finally {
    archiving.value = false
  }
}

let requestId = 0
async function load(): Promise<void> {
  if (!apiEnabled || !adminAuth.isLoggedIn) return
  const current = ++requestId
  loading.value = true
  loadError.value = ''
  try {
    const [response, accounts, owing] = await Promise.all([
      referralsRepository.list(currentQuery()),
      referralsRepository.balances(),
      referralsRepository.debtors(),
    ])
    if (current === requestId) {
      result.value = response
      balances.value = accounts
      debtors.value = owing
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

/**
 * Who the report is about (2026-12-19): the pressed card, or else the one
 * driver the search box points at — so the download is the page as filtered.
 */
const reportDriver = computed(() => {
  if (selected.value) return { towTruckId: selected.value.towTruckId, name: selected.value.name }
  return searchedDriver(result.value?.items ?? [], search.value, role.value)
})
const pageFilters = computed(() => ({ status: status.value, source: source.value, role: role.value, search: search.value.trim() }))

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
watch([status, source, role, days], () => void load())

/**
 * «He paid everything» / «we paid him everything» from a card (2026-12-19).
 * The confirmed amount travels with the request: if anything changed since the
 * card was drawn, the server refuses and the page reloads with the new sum.
 */
const settling = ref<number | null>(null)
const settleNote = ref('')

async function settle(balance: ReferralBalance, side: ReferralSettleSide): Promise<void> {
  if (settling.value !== null) return
  const amount = side === 'commission' ? balance.owesUs : balance.weOwe
  const ok = await confirmDialog({
    title: side === 'commission' ? `${balance.name}-ը վճարե՞ց ամբողջը` : `Տվե՞լ եք ${balance.name}-ին ամբողջը`,
    message:
      side === 'commission'
        ? `Նրա բոլոր չվճարված միջնորդավճարները՝ ընդամենը ${formatPrice(amount)}, կնշվեն վճարված բոլոր պատվերներում։`
        : `Նրա ուղարկած պատվերների բոլոր չտրված բաժինները՝ ընդամենը ${formatPrice(amount)}, կնշվեն «բաժինը տրված է»։`,
    confirmLabel: 'Այո, նշել վճարված',
    cancelLabel: 'Ոչ',
  })
  if (!ok) return
  settling.value = balance.towTruckId
  settleNote.value = ''
  try {
    const { count } = await referralsRepository.settle(balance.towTruckId, side, amount)
    settleNote.value = `${balance.name}՝ ${count} պատվեր նշվեց վճարված (${formatPrice(amount)})։`
  } catch (error) {
    settleNote.value = extractErrorMessage(error, 'Նշել չհաջողվեց։')
  } finally {
    settling.value = null
    await load()
  }
}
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

      <section class="referrals-page__period">
        <AppChoiceChips v-model="days" :options="PERIOD_OPTIONS" name="referral-period" />
        <div v-if="result" class="referrals-page__stats">
          <div class="referrals-page__stat">
            <span>Պատվերներ</span>
            <strong>{{ result.period.orders }}</strong>
            <small>
              Ադմինից {{ result.period.bySource.ADMIN }} · Կայքից {{ result.period.bySource.SITE }} · Վարորդից
              {{ result.period.bySource.DRIVER }}
            </small>
          </div>
          <div class="referrals-page__stat">
            <span>Պատվերների գումարը</span>
            <strong>{{ formatPrice(result.period.orderTotal) }}</strong>
          </div>
          <div class="referrals-page__stat">
            <span>Մեր միջնորդավճարը</span>
            <strong>{{ formatPrice(result.period.commission) }}</strong>
            <small>
              վճարված {{ formatPrice(result.period.commissionPaid) }} · չվճարված
              {{ formatPrice(result.period.commission - result.period.commissionPaid) }}
            </small>
          </div>
          <div class="referrals-page__stat">
            <span>Վարորդների բաժինները</span>
            <strong>{{ formatPrice(result.period.shares) }}</strong>
          </div>
          <div class="referrals-page__stat referrals-page__stat--net">
            <span>Մեզ մնում է</span>
            <strong>{{ formatPrice(result.period.ourNet) }}</strong>
          </div>
        </div>
      </section>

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
          <AppButton
            v-if="result.summary.noAmount > 0"
            variant="ghost"
            size="sm"
            :disabled="archiving"
            class="referrals-page__archive"
            @click="archiveWithoutAmount"
          >
            Արխիվացնել
          </AppButton>
          <small v-if="archiveNote" role="status">{{ archiveNote }}</small>
        </div>
      </div>

      <p v-if="settleNote" class="referrals-page__note" role="status">{{ settleNote }}</p>

      <section v-if="balances.length" class="referrals-page__balances">
        <h2>
          Վարորդներ, որոնք մեզ պատվեր են ուղարկում
          <span class="referrals-page__count">{{ balances.length }}</span>
        </h2>
        <div class="referrals-page__balance-strip">
          <ReferralBalanceCard
            v-for="b in balances"
            :key="b.towTruckId"
            :balance="b"
            :selected="b.towTruckId === focusTowTruckId"
            :busy="settling === b.towTruckId"
            @open="openDriver(b)"
            @settle="settle(b, $event)"
          />
        </div>
      </section>

      <section v-if="debtors.length" class="referrals-page__balances">
        <h2>
          Վարորդներ, որոնց մենք ենք պատվեր փոխանցել · պարտք ունեն
          <span class="referrals-page__count">{{ debtors.length }} · {{ formatPrice(debtorsTotal) }}</span>
        </h2>
        <div class="referrals-page__balance-strip">
          <ReferralBalanceCard
            v-for="d in debtors"
            :key="d.towTruckId"
            :balance="d"
            :selected="d.towTruckId === focusTowTruckId"
            :busy="settling === d.towTruckId"
            @open="openDriver(d)"
            @settle="settle(d, $event)"
          />
        </div>
      </section>

      <section class="referrals-page__filters">
        <AppChoiceChips v-model="status" :options="statusOptions" name="referral-status" />
        <AppChoiceChips v-model="source" :options="SOURCE_OPTIONS" name="referral-source-filter" />
        <AppInput v-model="search" placeholder="Վարորդի անուն կամ հեռախոս" class="referrals-page__search" />
        <AppButton variant="outline" @click="reportOpen = true">Ներբեռնել հաշվետվություն</AppButton>
      </section>
      <div v-if="search.trim()" class="referrals-page__role">
        <span>Այս վարորդի՝</span>
        <AppChoiceChips v-model="role" :options="ROLE_OPTIONS" name="referral-role" />
      </div>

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
      <ReferralReportDialog v-model="reportOpen" :driver="reportDriver" :filters="pageFilters" />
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

  &__period {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }

  &__stats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
    gap: var(--space-3);
  }

  &__stat {
    display: flex;
    flex-direction: column;
    gap: 2px;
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

    small {
      color: var(--color-text-secondary);
      font-size: 0.78rem;
    }

    &--net {
      background: var(--color-success-bg);

      strong {
        color: var(--color-success);
      }
    }
  }

  &__note {
    margin: 0 0 var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
  }

  &__totals {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }

  &__archive {
    align-self: flex-start;
    margin-top: var(--space-1);
    padding-inline: 0;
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
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: var(--space-2);
      margin: 0 0 var(--space-2);
      font-size: 1.1rem;
    }
  }

  &__count {
    padding: 1px var(--space-2);
    border-radius: var(--radius-full);
    background: var(--color-bg);
    color: var(--color-text-secondary);
    font-size: 0.85rem;
    font-weight: 600;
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
