<template>
  <NConfigProvider :theme="darkTheme" abstract>
    <SetupInAppScope />
    <AkariResourceProvider :value="resources">
      <div ref="panel" class="flex flex-col items-end gap-1.5 text-xs text-white">
        <NButton
          v-if="store.hovered || expanded"
          size="small"
          type="primary"
          @click="expanded = !expanded"
        >
          {{ t(expanded ? 'collapseDetails' : 'mayhemDetails') }}
        </NButton>
        <div
          v-if="offer.length || expanded || showDestiny"
          class="card box-border flex w-full flex-col gap-2 rounded-lg px-3 py-2"
        >
          <div class="flex items-center gap-2">
            <ChampionIcon :champion-id="store.championId" class="size-6 rounded-full" />
            <strong class="text-sm">{{ resources.champions.name(store.championId) }}</strong>
            <span v-if="offer.length" class="ml-auto text-white/70">{{
              t('mayhemRecommendations')
            }}</span>
          </div>
          <div v-if="offer.length" class="flex flex-col gap-1">
            <div
              v-for="(slot, index) in cards"
              :key="index"
              class="flex items-center gap-1.5 rounded px-1.5 py-1"
              :class="slot.id && slot.id === best ? 'bg-teal-300/15 text-teal-200' : 'bg-white/5'"
            >
              <span class="text-white/60">{{ t(`mayhemPositions.${index}`) }}</span>
              <span class="min-w-0 flex-1 truncate">{{
                slot.id ? resources.augments.name(slot.id) : t('mayhemUnknown')
              }}</span>
              <span v-if="slot.id && slot.id === best" class="text-[10px]">{{
                t('mayhemRecommended')
              }}</span>
              <div class="flex flex-col items-end">
                <div class="flex items-baseline gap-1.5 tabular-nums">
                  <span v-if="slot.row?.games != null" class="text-[10px] text-white/70">{{
                    t('mayhemGames', { count: slot.row.games })
                  }}</span>
                  <strong>{{
                    slot.row?.winRate != null ? percent(slot.row.winRate) : slot.row?.rating || '—'
                  }}</strong>
                </div>
                <span v-if="slot.row" class="text-[10px] text-white/70"
                  >{{ t(`mayhemSource.${slot.row.source}`) }} ·
                  {{ t(`mayhemTier.${slot.row.band ?? 'all'}`)
                  }}<template v-if="slot.row.lowSample">
                    · {{ t('mayhemLowSample') }}</template
                  ></span
                >
              </div>
            </div>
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
import { bestOffer } from '@secondary-window/activity/champion-bench/mayhem/augment-recommendations'
import { useMayhemRecommendations } from '@secondary-window/activity/champion-bench/mayhem/useMayhemRecommendations'
import { useResizeObserver } from '@vueuse/core'
import { useTranslation } from 'i18next-vue'
import { NButton, NConfigProvider, darkTheme } from 'naive-ui'
import { computed, ref, watch } from 'vue'

import { DESTINY_ID, matchOffer } from './offer'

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
    if (item.nameTRA) names.push({ id: item.id, name: item.nameTRA })
  }
  return names
})
const offer = computed(() => matchOffer(store.titles, catalog.value))
const cards = computed(() =>
  offer.value.map((id) => ({ id, row: recommendations.value.find((row) => row.augmentId === id) }))
)
const best = computed(() => bestOffer(offer.value, recommendations.value))
const destinySelected = ref(false)
const recentPick = ref(false)
const showDestiny = computed(
  () =>
    offer.value.includes(DESTINY_ID) ||
    (destinySelected.value && (expanded.value || recentPick.value))
)

// Repeated OCR misses after a pick should not cancel the item preview timer.
const destinySlot = computed(() => (offer.value.length ? offer.value.indexOf(DESTINY_ID) : null))
watch(destinySlot, (current, previous, cleanup) => {
  if (current !== null || store.clicked < 0 || previous !== store.clicked) return
  destinySelected.value = true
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
  [showDestiny, band, expanded],
  ([show]) => {
    if (show) void loadDestiny()
  },
  { immediate: true }
)

const percent = (value: number) => `${(value * 100).toFixed(1)}%`
const sourceName = (source: string) =>
  source === 'opgg' ? t('mayhemAramReference') : t(`mayhemSource.${source}`)
const layout = () => wm.mayhemWindow.layout(expanded.value, panel.value?.offsetHeight || 36)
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
.card {
  background: rgb(16 23 35 / 95%);
  border: 1px solid rgb(164 200 220 / 28%);
  max-height: 580px;
  overflow-y: auto;
  scrollbar-width: thin;
}
</style>
