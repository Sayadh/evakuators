<script setup lang="ts">
import { SITE_NAME } from '~/constants/site'
import { adminDriversRepository, isApiEnabled } from '~/repositories'
import { useAdminAuthStore } from '~/stores/adminAuth'
import type { AdminDriver } from '~/types/adminDriver'
import type { AdminNearestResponse } from '~/types/adminNearest'
import { nearestDistanceLine, nearestPositionLine } from '~/utils/adminNearest'
import { parseCoordinates } from '~/utils/coordinates'
import { extractErrorMessage } from '~/utils/errors'

useSeoMetaData({
  title: `Մոտակա վարորդներ | ${SITE_NAME}`,
  description: 'Ներքին էջ',
  path: '/admin',
  noindex: true,
})

const apiEnabled = isApiEnabled()
const adminAuth = useAdminAuthStore()

const input = ref('')
const inputError = ref('')
const result = ref<AdminNearestResponse | null>(null)
const loading = ref(false)
const loadError = ref('')
const referTarget = ref<AdminDriver | null>(null)

async function search(): Promise<void> {
  const point = parseCoordinates(input.value)
  if (!point.ok) {
    inputError.value = point.error
    return
  }
  inputError.value = ''
  loading.value = true
  loadError.value = ''
  try {
    result.value = await adminDriversRepository.nearest({ latitude: point.latitude, longitude: point.longitude })
  } catch (error) {
    loadError.value = extractErrorMessage(error, 'Որոնումը չհաջողվեց։')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="container nearest-page">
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
      <header class="nearest-page__header">
        <h1>Մոտակա վարորդներ</h1>
        <nav class="nearest-page__nav">
          <NuxtLink to="/admin/drivers">Վարորդներ</NuxtLink>
          <NuxtLink to="/admin">← Ադմին վահանակ</NuxtLink>
        </nav>
      </header>

      <form class="nearest-page__form" novalidate @submit.prevent="search">
        <AppInput v-model="input" placeholder="40.1792, 44.4991" :error="inputError" class="nearest-page__input" />
        <AppButton type="submit" :disabled="loading">{{ loading ? 'Որոնվում է…' : 'Գտնել' }}</AppButton>
      </form>
      <p class="nearest-page__hint">
        Տեղադրեք հաճախորդի կոորդինատները։ Հավելվածում ազատ վարորդի հեռավորությունը հաշվվում է նրա թարմ դիրքից,
        մյուսներինը՝ պրոֆիլի կայանատեղից։
      </p>

      <p v-if="loadError" class="nearest-page__error" role="alert">{{ loadError }}</p>
      <EmptyState
        v-if="result && result.items.length === 0"
        title="Այս կետի մոտ վարորդ չգտնվեց"
        icon="truck"
      />
      <template v-else-if="result">
        <p v-if="!result.routed" class="nearest-page__hint">
          Ճանապարհային հեռավորությունն այս պահին հասանելի չէ, ցույց է տրված ուղիղ գծով։
        </p>
        <div class="nearest-page__grid" :class="{ 'nearest-page__grid--stale': loading }">
          <AdminDriverCard
            v-for="item in result.items"
            :key="item.driver.id"
            :driver="item.driver"
            @refer="referTarget = item.driver"
          >
            <p class="nearest-page__distance">
              <strong>{{ nearestDistanceLine(item) }}</strong>
              <span :class="{ 'nearest-page__live': item.position === 'APP' }">{{ nearestPositionLine(item) }}</span>
            </p>
          </AdminDriverCard>
        </div>
      </template>
    </template>

    <ReferralDialog :driver="referTarget" initial-region="" initial-place="" @close="referTarget = null" />
  </div>
</template>

<style scoped lang="scss">
.nearest-page {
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

  &__form {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    max-width: 520px;
  }

  &__input {
    flex: 1;
  }

  &__hint {
    color: var(--color-text-secondary);
    font-size: 0.85rem;
  }

  &__error {
    color: var(--color-danger);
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

  &__distance {
    display: flex;
    flex-direction: column;
    margin: 0;
    font-size: 0.8rem;

    span {
      color: var(--color-text-secondary);
    }

    .nearest-page__live {
      color: var(--color-success);
      font-weight: 600;
    }
  }
}
</style>
