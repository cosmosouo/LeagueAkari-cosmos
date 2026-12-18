<template>
  <BenchTooltip :text="tooltip">
    <button
      type="button"
      class="group focus-visible:outline-la-link relative flex size-(--bench-icon-size) shrink-0 cursor-pointer appearance-none rounded-sm border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2 enabled:hover:brightness-110 disabled:cursor-not-allowed"
      :aria-label="tooltip"
      :class="{ 'bench-best': best }"
      :disabled="champion.availability !== 'available'"
      @click="emit('choose', true)"
      @contextmenu.prevent="champion.availability === 'available' && emit('choose', false)"
    >
      <ChampionIcon
        :champion-id="champion.championId"
        class="box-border size-full rounded-sm border border-solid"
        :class="
          champion.availability === 'available'
            ? 'border-la-line/36 group-hover:border-la-link'
            : 'border-la-line/20 brightness-75 grayscale'
        "
      />
      <span v-if="best" class="best-star" aria-hidden="true">★</span>
      <span
        v-if="champion.rank"
        class="rank bg-la-text/90 text-la-card pointer-events-none absolute bottom-0 left-0 rounded-xs px-0.5 text-[9px] leading-3 font-bold tabular-nums"
        aria-hidden="true"
      >
        #{{ champion.rank }}
      </span>
      <span
        v-if="champion.availability === 'locked'"
        class="bg-la-muted text-la-text pointer-events-none absolute -right-px -bottom-px flex size-3.5 items-center justify-center rounded-sm"
        aria-hidden="true"
      >
        <NIcon :size="10"><LockClosed /></NIcon>
      </span>
    </button>
  </BenchTooltip>
</template>

<script setup lang="ts">
import ChampionIcon from '@renderer-shared/components/widgets/ChampionIcon.vue'
import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import { LockClosed } from '@vicons/ionicons5'
import { useTranslation } from 'i18next-vue'
import { NIcon } from 'naive-ui'
import { computed } from 'vue'

import BenchTooltip from './BenchTooltip.vue'
import type { BenchChampionOption } from './types'

const { champion, best } = defineProps<{ champion: BenchChampionOption; best?: boolean }>()
const emit = defineEmits<{ choose: [complete: boolean] }>()

const resources = useAkariResourceProvider()
const { t } = useTranslation()

const label = computed(() => {
  const name = resources.champions.name(champion.championId)
  if (champion.availability === 'available') {
    return best ? `${name} · ${t('activity.championBench.mayhemRecommended')}` : name
  }

  return t(`activity.championBench.${champion.availability}`, { name })
})

const tooltip = computed(() => {
  if (!champion.rank || !champion.rankMode) return label.value

  const source = champion.rankSource ?? 'qq101'
  const sourceName = t(`activity.championBench.mayhemSource.${source}`)
  const sourceLabel = champion.grade ? `${sourceName} ${champion.grade}` : sourceName
  const rank = t('lanMobile.miniRank', {
    source: sourceLabel,
    rank: champion.rank,
    mode: t(`opgg.filters.modes.${champion.rankMode}`)
  })

  return t('lanMobile.miniRankTooltip', {
    champion: label.value,
    rank
  })
})
</script>

<style scoped>
.bench-best {
  box-shadow:
    0 0 0 2px #f5c75b,
    0 0 8px #ffba2770;
}
.best-star,
.bench-best .rank {
  color: #30210c;
  background: #ffda76;
}
.best-star {
  pointer-events: none;
  position: absolute;
  top: -1px;
  right: -1px;
  font-size: 11px;
  line-height: 13px;
  padding-inline: 1px;
  border-bottom-left-radius: 4px;
}
</style>
