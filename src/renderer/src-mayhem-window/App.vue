<template>
  <NConfigProvider :theme="darkTheme" abstract>
    <SetupInAppScope />
    <AkariResourceProvider :value="resources">
      <OfferCards v-if="cards.length" :cards="cards" />
      <EquipmentPanel
        v-if="store.shopOpen && !cards.length && store.settings.shop.tabs.length"
        :shop="shop"
        :owned="selection.ids"
        :destiny="destiny"
        :loading="loading"
        @layout="updateShop"
      />
      <div
        ref="panel"
        class="details flex flex-col items-end gap-1.5 text-xs text-white"
        :class="{ expanded, offering: cards.length }"
      >
        <NButton
          v-if="store.hovered || expanded"
          size="small"
          type="primary"
          @click="expanded = !expanded"
        >
          {{ t(expanded ? 'collapseDetails' : 'mayhemDetails') }}
        </NButton>
        <div
          v-if="expanded || (showDestiny && !store.shopOpen)"
          class="card box-border flex w-full flex-col gap-2 rounded-lg px-3 py-2"
        >
          <div class="flex items-center gap-2">
            <ChampionIcon :champion-id="store.championId" class="size-6 rounded-full" />
            <strong class="text-sm">{{ resources.champions.name(store.championId) }}</strong>
            <span v-if="selection.ids.length" class="ml-auto truncate text-white/70">{{
              selection.ids.map((id) => resources.augments.name(id)).join(' · ')
            }}</span>
          </div>
          <div v-if="expanded && cards.length" class="flex flex-col gap-1 text-white/70">
            <div
              v-for="card in cards.filter(Boolean)"
              :key="card?.id"
              class="flex items-center gap-1.5"
            >
              <template v-if="card">
                <span class="mr-auto truncate">{{ resources.augments.name(card.id) }}</span>
                <span v-if="card.games">{{ t('mayhemGames', { count: card.games }) }}</span>
                <span v-if="card.source">{{ t(`mayhemSource.${card.source}`) }}</span>
                <span>{{ t(`mayhemTier.${card.band ?? 'all'}`) }}</span>
              </template>
            </div>
            <span v-if="stages">{{ t('stageBasis') }}</span>
          </div>
          <section v-if="showDestiny" class="flex flex-col gap-1">
            <strong
              >{{ t('mayhemDestinyItems') }} · AramHex ·
              {{ t(`mayhemTier.${destiny?.band ?? 'all'}`) }}</strong
            >
            <div v-for="item in destiny?.items" :key="item.itemId" class="flex items-center gap-2">
              <ItemDisplay :item-id="item.itemId" :size="22" />
              <span>{{ resources.items.display(item.itemId)?.name ?? item.itemId }}</span>
              <span class="ml-auto text-teal-200 tabular-nums">{{ percent(item.winRate) }}</span>
            </div>
            <span v-if="!destiny?.items.length" class="text-white/65">{{
              t(destinyLoading ? 'mayhemLoading' : 'mayhemNoItems')
            }}</span>
          </section>
          <template v-if="expanded">
            <div v-if="!store.ocrAvailable" class="text-amber-200">{{ t('ocrUnavailable') }}</div>
            <section v-if="builds.length" class="flex flex-col gap-1.5">
              <div class="flex items-center justify-between">
                <strong>{{ t('mayhemBuilds') }}</strong><span class="text-white/65"
                  >{{ sourceName(buildSource) }} · {{ t('mayhemTier.all') }}</span
                >
              </div>
              <div v-for="(row, index) in builds" :key="index" class="flex items-center gap-1">
                <ItemDisplay
                  v-for="(id, slot) in row.itemIds"
                  :key="slot"
                  :item-id="id"
                  :size="27"
                />
                <strong class="ml-auto text-teal-200 tabular-nums">{{
                  percent(row.winRate)
                }}</strong>
              </div>
            </section>
            <section v-if="skills.length" class="flex flex-col gap-1.5">
              <div class="flex items-center justify-between">
                <strong>{{ t('mayhemSkillOrder') }}</strong><span class="text-white/65"
                  >{{ sourceName(skillSource) }} · {{ t('mayhemTier.all') }}</span
                >
              </div>
              <div v-for="(plan, index) in skills" :key="index" class="flex items-center gap-2">
                <div class="flex flex-wrap gap-0.5">
                  <span
                    v-for="(key, level) in plan.order"
                    :key="level"
                    class="rounded-sm bg-white/10 px-0.5 font-mono"
                    :class="{ 'text-amber-200': key === 'R' }"
                    >{{ key }}</span
                  >
                </div>
                <strong class="ml-auto text-teal-200 tabular-nums">{{
                  percent(plan.winRate)
                }}</strong>
              </div>
            </section>
            <span v-if="loading" class="text-white/60">{{ t('mayhemLoading') }}</span>
            <div
              v-else-if="!builds.length || !skills.length || !version"
              class="flex items-center justify-between text-white/70"
            >
              {{
                t(
                  !builds.length || !skills.length
                    ? 'mayhemDetailsUnavailable'
                    : 'mayhemStatsUnavailable'
                )
              }}
              <NButton size="tiny" @click="refresh">{{ t('mayhemRetry') }}</NButton>
            </div>
          </template>
        </div>
      </div>
    </AkariResourceProvider>
  </NConfigProvider>
</template>

<script setup lang="ts">
import ChampionIcon from '@renderer-shared/components/widgets/ChampionIcon.vue'
import ItemDisplay from '@renderer-shared/components/widgets/ItemDisplay.vue'
import { useColorThemeAttr } from '@renderer-shared/composables/useColorThemeAttr'
import {
  AkariResourceProvider,
  createAkariResourceProvider
} from '@renderer-shared/providers/akari-resource'
import { useInstance } from '@renderer-shared/shards'
import { useAppCommonStore } from '@renderer-shared/shards/app-common/store'
import { useExtraAssetsStore } from '@renderer-shared/shards/extra-assets/store'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { SetupInAppScope } from '@renderer-shared/shards/setup-in-app-scope/setup-in-app-scope-component'
import { WindowManagerRenderer } from '@renderer-shared/shards/window-manager'
import { useMayhemWindowStore } from '@renderer-shared/shards/window-manager/store'
import { useMayhemRecommendations } from '@secondary-window/activity/champion-bench/mayhem/useMayhemRecommendations'
import type { MayhemShopBounds } from '@shared/shards/window-manager'
import { useResizeObserver } from '@vueuse/core'
import { useTranslation } from 'i18next-vue'
import { NButton, NConfigProvider, darkTheme } from 'naive-ui'
import { computed, ref, shallowRef, watch } from 'vue'

import EquipmentPanel from './EquipmentPanel.vue'
import OfferCards from './OfferCards.vue'
import {
  DESTINY_ID,
  type Selection,
  matchOffer,
  readOwned,
  recordChoice,
  scoreOffer
} from './offer'

const { t } = useTranslation('renderer', { keyPrefix: 'activity.championBench' })
const app = useAppCommonStore()
useColorThemeAttr(() => app.resolvedTheme)
const resources = createAkariResourceProvider()
const store = useMayhemWindowStore()
const wm = useInstance(WindowManagerRenderer)
const league = useLeagueClientStore()
const extra = useExtraAssetsStore()
const expanded = ref(false)
const panel = ref<HTMLElement>()
const band = computed(() => (store.settings.band === 'all' ? null : store.settings.band))
const {
  recommendations,
  baselines,
  stages,
  shop,
  builds,
  skills,
  buildSource,
  skillSource,
  version,
  destiny,
  destinyLoading,
  loadDestiny,
  loading,
  refresh
} = useMayhemRecommendations(
  computed(() => store.championId),
  band,
  true
)

const catalog = computed(() => {
  const names = Object.values(extra.kiwiAugmentsMap).flatMap((item) =>
    [item.name_cn, item.name_en]
      .filter(Boolean)
      .map((name) => ({ id: Number(item.augmentID), name }))
  )
  for (const item of Object.values(league.gameData.augments)) {
    if (item.id >= 1000 && item.nameTRA) names.push({ id: item.id, name: item.nameTRA })
  }
  return names
})
const offer = computed(() => (store.shopOpen ? [] : matchOffer(store.titles, catalog.value)))
const selection = shallowRef<Selection>({ ids: [], rounds: 0 })
const cards = computed(() =>
  scoreOffer(
    offer.value,
    recommendations.value,
    selection.value,
    baselines.value,
    stages.value,
    resources.augments.rarities
  )
)
const recentPick = ref(false)
const destinySelected = computed(() => selection.value.ids.includes(DESTINY_ID))
const showDestiny = computed(
  () =>
    offer.value.includes(DESTINY_ID) ||
    (destinySelected.value && (expanded.value || recentPick.value))
)

// A reroll updates the visible titles. Only commit a click after the offer closes.
watch(offer, (current, previous) => {
  const id = previous[store.clicked]
  if (current.length || !id || store.shopOpen || selection.value.ids.includes(id)) return
  selection.value = recordChoice(selection.value, id)
})

watch(
  [() => store.owned, () => resources.augments.rarities],
  ([owned, rarities]) => {
    selection.value = readOwned(selection.value, owned, rarities)
  },
  { immediate: true }
)

watch(destinySelected, (selected, _, cleanup) => {
  if (!selected) return
  recentPick.value = true
  const timeout = setTimeout(() => {
    recentPick.value = false
  }, 15000)
  cleanup(() => {
    clearTimeout(timeout)
    recentPick.value = false
  })
})

watch(
  [showDestiny, band, expanded, destinySelected, () => store.shopOpen],
  ([show, , , selected]) => {
    if (show || selected) void loadDestiny()
  },
  { immediate: true }
)

const percent = (value: number) => `${(value * 100).toFixed(1)}%`
const sourceName = (source: string) =>
  source === 'opgg' ? t('mayhemAramReference') : t(`mayhemSource.${source}`)
let shopBounds: MayhemShopBounds | null = null
const layout = () =>
  wm.mayhemWindow.layout(expanded.value, panel.value?.offsetHeight || 36, shopBounds)
const updateShop = (bounds: MayhemShopBounds | null) => {
  shopBounds = bounds
  void layout()
}
useResizeObserver(panel, layout)
watch(expanded, layout, { flush: 'post' })
</script>

<style>
html,
body,
#app {
  margin: 0;
  background: transparent;
  overflow: hidden;
  user-select: none;
  font-family: 'Segoe UI', 'Microsoft YaHei', sans-serif;
}
.details {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 326px;
}
.details.expanded {
  width: 376px;
}
.details.offering .card {
  max-height: calc(30vh - 44px);
}
.card {
  background: rgb(16 23 35 / 95%);
  border: 1px solid rgb(164 200 220 / 28%);
  max-height: min(580px, calc(100vh - 52px));
  overflow-y: auto;
  scrollbar-width: thin;
}
</style>
