<script setup lang="ts">
import { referralsRepository } from '~/repositories'
import type { Referral } from '~/types/referral'
import { extractErrorMessage } from '~/utils/errors'
import { formatDateNumeric, formatDateTimeNumeric } from '~/utils/formatters'
import { formatLocalPhone, getPhoneHref } from '~/utils/formatPhone'
import { formatPrice } from '~/utils/formatPrice'
import { parseOrderAmount } from '~/utils/referralCommission'
import { referralMessage } from '~/utils/referralMessage'

/**
 * `focusTowTruckId`: the driver the page is looking at. His rows then read from
 * his side — a job we gave him, or one he sent us — each in its own colour.
 */
const props = defineProps<{ referral: Referral; focusTowTruckId?: number | null }>()
const emit = defineEmits<{ changed: [] }>()

const editing = ref(props.referral.orderAmount === undefined)
const amount = ref(props.referral.orderAmount?.toString() ?? '')
const busy = ref(false)
const error = ref('')

const SOURCE_LABELS = { SITE: 'Կայքից', ADMIN: 'Ադմինից', DRIVER: 'Վարորդից' } as const

const side = computed<'received' | 'sent' | null>(() => {
  if (!props.focusTowTruckId) return null
  if (props.referral.referrer?.towTruckId === props.focusTowTruckId) return 'sent'
  return props.referral.towTruckId === props.focusTowTruckId ? 'received' : null
})

const parsedAmount = computed(() => parseOrderAmount(amount.value))
const paid = computed(() => props.referral.commissionPaidAt !== undefined)
const sharePaid = computed(() => props.referral.referrerSharePaidAt !== undefined)
const settled = computed(() => {
  if (side.value === 'sent') return sharePaid.value
  if (side.value === 'received') return paid.value
  return paid.value && (props.referral.referrerShare === undefined || sharePaid.value)
})
// Asked only while the amount field is open (2026-12-16): every row used to
// fetch a quote on mount for the amount it already had, so a long list fired
// one request per row at once and ran straight into the API's rate limit (429).
/*
 * Re-assign or cancel (2026-12-16): only while none of its money has moved —
 * the backend refuses after that too; this only keeps the buttons honest.
 */
const canChange = computed(() => !paid.value && !sharePaid.value)
const partiesOpen = ref(false)

async function cancelReferral(): Promise<void> {
  const ok = await confirmDialog({
    title: 'Չեղարկե՞լ այս փոխանցումը',
    message:
      'Պատվերը կհանվի բոլոր ցուցակներից, հաշվարկներից և վարորդի վիճակագրությունից։ ' +
      'Օգտագործեք, եթե սխալմամբ է գրանցվել կամ պատվերը չի կայացել։',
    confirmLabel: 'Չեղարկել պատվերը',
    cancelLabel: 'Ոչ',
    danger: true,
  })
  if (!ok) return
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await referralsRepository.cancel(props.referral.id)
    emit('changed')
  } catch (cause) {
    error.value = extractErrorMessage(cause, 'Չհաջողվեց։')
  } finally {
    busy.value = false
  }
}

const quote = useCommissionQuote(computed(() => (editing.value ? parsedAmount.value : null)))
const rule = useCommissionRule()

async function run(action: () => Promise<Referral>): Promise<void> {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const updated = await action()
    editing.value = updated.orderAmount === undefined
    emit('changed')
  } catch (cause) {
    error.value = extractErrorMessage(cause, 'Չհաջողվեց։')
  } finally {
    busy.value = false
  }
}

/*
 * Where from → where to (2026-12-19), corrected in place. Words only — no money
 * hangs on them — so allowed on a paid job too, unlike the amount or the driver.
 */
const routeEditing = ref(false)
const routeFrom = ref('')
const routeTo = ref('')

function editRoute(): void {
  routeFrom.value = props.referral.routeFrom ?? props.referral.locationName ?? ''
  routeTo.value = props.referral.routeTo ?? ''
  error.value = ''
  routeEditing.value = true
}

async function saveRoute(): Promise<void> {
  const from = routeFrom.value.trim()
  if (!from) {
    error.value = 'Նշեք, թե որտեղից է պատվերը'
    return
  }
  await run(() => referralsRepository.setRoute(props.referral.id, from, routeTo.value.trim()))
  if (!error.value) routeEditing.value = false
}

function saveAmount(): void {
  const value = parsedAmount.value
  if (value) void run(() => referralsRepository.setAmount(props.referral.id, value))
}

const copied = ref(false)

async function copyMessage(): Promise<void> {
  await navigator.clipboard.writeText(referralMessage(props.referral, rule.value))
  copied.value = true
  setTimeout(() => (copied.value = false), 2000)
}

function setPaid(value: boolean): void {
  void run(() => referralsRepository.setPaid(props.referral.id, value))
}

function setSharePaid(value: boolean): void {
  void run(() => referralsRepository.setReferrerPaid(props.referral.id, value))
}
</script>

<template>
  <article class="referral-row" :class="{ 'referral-row--paid': settled, [`referral-row--${side}`]: side }">
    <p v-if="side === 'received'" class="referral-row__side">📥 Մենք ենք փոխանցել նրան</p>
    <p v-else-if="side === 'sent'" class="referral-row__side">📤 Նա է ուղարկել մեզ</p>

    <div v-if="side === 'sent' && referral.referrer" class="referral-row__who">
      <strong>{{ referral.referrer.name }}</strong>
      <a :href="getPhoneHref(referral.referrer.phone)">{{ formatLocalPhone(referral.referrer.phone) }}</a>
      <span class="referral-row__referrer">
        Կատարել է՝ <strong>{{ referral.driverName }}</strong>
        <a :href="getPhoneHref(referral.driverPhone)">{{ formatLocalPhone(referral.driverPhone) }}</a>
      </span>
    </div>
    <div v-else class="referral-row__who">
      <strong>{{ referral.driverName }}</strong>
      <a :href="getPhoneHref(referral.driverPhone)">{{ formatLocalPhone(referral.driverPhone) }}</a>
      <span v-if="referral.referrer" class="referral-row__referrer">
        Փոխանցել է՝ <strong>{{ referral.referrer.name }}</strong>
        <a :href="getPhoneHref(referral.referrer.phone)">{{ formatLocalPhone(referral.referrer.phone) }}</a>
      </span>
    </div>
    <form v-if="routeEditing" class="referral-row__route-form" @submit.prevent="saveRoute">
      <input v-model="routeFrom" class="referral-row__route-input" type="text" maxlength="200" placeholder="Որտեղից" aria-label="Որտեղից">
      <span aria-hidden="true">→</span>
      <input v-model="routeTo" class="referral-row__route-input" type="text" maxlength="200" placeholder="Ուր" aria-label="Ուր">
      <AppButton type="submit" size="sm" :disabled="busy">Պահպանել</AppButton>
      <button type="button" class="referral-row__link" :disabled="busy" @click="routeEditing = false">Չեղարկել</button>
    </form>
    <div v-else class="referral-row__meta">
      {{ formatDateTimeNumeric(referral.createdAt) }} ·
      {{ referral.routeFrom ?? referral.locationName }}<template v-if="referral.routeTo"> → {{ referral.routeTo }}</template>
      <button type="button" class="referral-row__link referral-row__route-edit" @click="editRoute">Փոխել</button>
      <span class="referral-row__source" :class="`referral-row__source--${referral.source.toLowerCase()}`">
        {{ SOURCE_LABELS[referral.source] }}
      </span>
    </div>

    <div class="referral-row__money">
      <template v-if="editing">
        <input
          v-model="amount"
          class="referral-row__input"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          placeholder="Գումար, ֏"
          @keyup.enter="saveAmount"
        >
        <span v-if="quote" class="referral-row__muted">→ {{ formatPrice(quote.commission) }}</span>
        <button type="button" class="referral-row__btn" :disabled="!parsedAmount || busy" @click="saveAmount">
          Պահպանել
        </button>
      </template>
      <template v-else>
        <span>{{ formatPrice(referral.orderAmount!) }}</span>
        <span class="referral-row__commission">միջնորդավճար՝ {{ formatPrice(referral.commission!) }}</span>
        <span v-if="referral.referrerShare !== undefined" class="referral-row__share">
          փոխանցողին՝ {{ formatPrice(referral.referrerShare) }}
        </span>
        <button v-if="!paid" type="button" class="referral-row__link" @click="editing = true">Փոխել</button>
      </template>
    </div>

    <div class="referral-row__paid">
      <!-- Seen from one driver's side, only his own money is settled: the executor's commission, or the referrer's share -->
      <template v-if="paid && side !== 'sent'">
        <span class="referral-row__paid-label">✓ Վճարված {{ formatDateNumeric(referral.commissionPaidAt!) }}</span>
        <button type="button" class="referral-row__link" :disabled="busy" @click="setPaid(false)">Չեղարկել</button>
      </template>
      <button
        v-else-if="!paid && side !== 'sent' && referral.commission !== undefined"
        type="button"
        class="referral-row__btn referral-row__btn--pay"
        :disabled="busy"
        @click="setPaid(true)"
      >
        Նշել վճարված
      </button>
      <template v-if="referral.referrerShare !== undefined && side !== 'received'">
        <template v-if="sharePaid">
          <span class="referral-row__paid-label">✓ Բաժինը տրված {{ formatDateNumeric(referral.referrerSharePaidAt!) }}</span>
          <button type="button" class="referral-row__link" :disabled="busy" @click="setSharePaid(false)">Չեղարկել</button>
        </template>
        <button
          v-else
          type="button"
          class="referral-row__btn referral-row__btn--share"
          :disabled="busy"
          @click="setSharePaid(true)"
        >
          Բաժինը տրված է
        </button>
      </template>
      <button type="button" class="referral-row__link" @click="copyMessage">
        {{ copied ? 'Պատճենված է ✓' : 'Տեքստ' }}
      </button>
      <template v-if="canChange">
        <button type="button" class="referral-row__link" :disabled="busy" @click="partiesOpen = true">Խմբագրել</button>
        <button type="button" class="referral-row__link referral-row__link--danger" :disabled="busy" @click="cancelReferral">
          Չեղարկել պատվերը
        </button>
      </template>
    </div>

    <ReferralPartiesDialog v-if="canChange" v-model="partiesOpen" :referral="referral" @saved="emit('changed')" />

    <p v-if="error" class="referral-row__error" role="alert">{{ error }}</p>
  </article>
</template>

<style scoped lang="scss">
.referral-row {
  display: grid;
  grid-template-columns: minmax(160px, 1.2fr) minmax(160px, 1.5fr) minmax(220px, 2fr) minmax(140px, 1fr);
  align-items: center;
  gap: var(--space-2) var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  border-left: 3px solid var(--color-danger);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  font-size: 0.875rem;

  &--paid {
    border-left-color: var(--color-success);
  }

  &--received {
    border-top-color: #9cc3ea;
    border-right-color: #9cc3ea;
    border-bottom-color: #9cc3ea;
    background: #eef5fc;
  }

  &--sent {
    border-top-color: #f0c27a;
    border-right-color: #f0c27a;
    border-bottom-color: #f0c27a;
    background: #fff6e6;
  }

  &__side {
    grid-column: 1 / -1;
    margin: 0;
    font-weight: 700;
  }

  &--received &__side {
    color: #1d5fa3;
  }

  &--sent &__side {
    color: #a05f00;
  }

  @media (max-width: 900px) {
    grid-template-columns: 1fr;
  }

  &__who {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  &__meta,
  &__muted {
    color: var(--color-text-secondary);
  }

  &__source {
    margin-left: 4px;
    padding: 1px 6px;
    border-radius: var(--radius-full);
    background: var(--color-bg);
    font-size: 0.75rem;

    &--site {
      background: var(--color-success-bg);
      color: var(--color-success);
    }

    &--driver {
      background: var(--color-primary);
      color: var(--color-surface);
    }
  }

  &__referrer {
    margin-top: 2px;
    color: var(--color-text-secondary);

    a {
      margin-left: 4px;
    }
  }

  &__share {
    color: var(--color-text-secondary);
  }

  &__money,
  &__paid {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  &__route-form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  &__route-input {
    flex: 1 1 120px;
    min-width: 0;
    height: 32px;
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
  }

  &__route-edit {
    margin-left: 4px;
    font-size: 0.8125rem;
  }

  &__input {
    width: 110px;
    height: 32px;
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
  }

  &__commission {
    font-weight: 600;
  }

  &__btn {
    height: 32px;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-primary);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    color: var(--color-primary);
    font-weight: 600;
    cursor: pointer;

    &:disabled {
      opacity: 0.5;
      cursor: default;
    }

    &--pay {
      border-color: var(--color-success);
      background: var(--color-success);
      color: var(--color-surface);
    }

    &--share {
      border-color: var(--color-text-secondary);
      color: var(--color-text);
    }
  }

  &__link {
    border: none;
    background: none;
    color: var(--color-text-secondary);
    text-decoration: underline;
    cursor: pointer;
  }

  &__paid-label {
    color: var(--color-success);
  }

  &__error {
    grid-column: 1 / -1;
    margin: 0;
    color: var(--color-danger);
  }
}

.referral-row__link--danger {
  color: var(--color-danger, #b42318);
}
</style>
