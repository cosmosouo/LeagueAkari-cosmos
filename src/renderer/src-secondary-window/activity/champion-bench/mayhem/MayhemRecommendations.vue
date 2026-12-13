<template>
  <div v-if="championId > 0 && visibleRecommendations.length" class="flex flex-col gap-1.5">
    <div class="flex items-center justify-between gap-2">
      <span class="text-xs font-semibold">
        {{ t('activity.championBench.mayhemRecommendations') }}
      </span>
      <span v-if="version" class="text-la-fg/60 text-[10px]">
        {{ t('activity.championBench.mayhemSampleBasis', { date: formattedDate }) }}
      </span>
    </div>

    <div class="flex flex-wrap gap-1">
      <NPopover v-for="recommendation in visibleRecommendations" :key="recommendation.augmentId">
        <template #trigger>
          <span
            class="border-la-line/16 bg-la-card-soft text-la-fg flex cursor-help items-center gap-1 rounded border border-solid px-1 py-0.5 text-left text-[11px] leading-tight"
            :aria-label="augmentLabel(recommendation)"
          >
            <AugmentDisplay :augment-id="recommendation.augmentId" :size="22" />
            <span class="max-w-24 truncate">{{
              resources.augments.name(recommendation.augmentId)
            }}</span>
            <span v-if="recommendation.winRate !== null" class="text-la-link tabular-nums">
              {{ percent(recommendation.winRate) }}
            </span>
            <span v-else-if="recommendation.rating" class="text-la-link">
              {{ recommendation.rating }}
            </span>
            <span class="text-la-fg/60">{{
              t(`activity.championBench.mayhemTier.${recommendation.band ?? 'all'}`)
            }}</span>
          </span>
        </template>
        <div class="flex max-w-56 flex-col gap-1 text-xs">
          <span class="font-semibold">{{ resources.augments.name(recommendation.augmentId) }}</span>
          <span>
            {{ t(`activity.championBench.mayhemSource.${recommendation.source}`) }}
            ·
            {{ t(`activity.championBench.mayhemTier.${recommendation.band ?? 'all'}`) }}
          </span>
          <span v-if="recommendation.winRate !== null">
            {{
              t('activity.championBench.mayhemWinRate', { rate: percent(recommendation.winRate) })
            }}
          </span>
          <span v-if="recommendation.rating">
            {{ t(`activity.championBench.mayhemSource.${recommendation.ratingSource}`) }} ·
            {{ t('activity.championBench.mayhemRating', { rating: recommendation.rating }) }}
          </span>
          <span v-if="recommendation.lowSample" class="text-la-fg/55">
            {{ t('activity.championBench.mayhemLowSample') }}
          </span>
        </div>
      </NPopover>
    </div>
  </div>
</template>

<script setup lang="ts">
import AugmentDisplay from '@renderer-shared/components/widgets/AugmentDisplay.vue'
import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import type { AramhexBand } from '@shared/data-sources/aramhex'
import { useTranslation } from 'i18next-vue'
import { NPopover } from 'naive-ui'
import { computed } from 'vue'

import { useMayhemRecommendations } from './useMayhemRecommendations'

const {
  championId,
  band = null,
  maxAugments = 4
} = defineProps<{
  championId: number
  band?: AramhexBand | null
  maxAugments?: number
}>()

const { t } = useTranslation()
const resources = useAkariResourceProvider()
const currentChampionId = computed(() => championId)
const currentBand = computed(() => band)
const { recommendations, version } = useMayhemRecommendations(currentChampionId, currentBand)

const visibleRecommendations = computed(() =>
  recommendations.value.filter((row) => !row.lowSample).slice(0, maxAugments)
)
const formattedDate = computed(() => {
  const date = version.value
  const match = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(date)
  return match ? `${match[1]}-${match[2]}-${match[3]}` : date
})

const percent = (value: number) => `${(value * 100).toFixed(1)}%`

const augmentLabel = (recommendation: (typeof visibleRecommendations.value)[number]) =>
  [
    resources.augments.name(recommendation.augmentId),
    recommendation.winRate === null ? null : percent(recommendation.winRate)
  ]
    .filter(Boolean)
    .join(' · ')
</script>
