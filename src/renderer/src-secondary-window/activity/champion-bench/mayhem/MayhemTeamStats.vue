<template>
  <div
    v-if="team.length && enabled"
    class="mx-auto flex w-full max-w-120 flex-wrap items-center gap-1.5 pt-2"
    role="list"
    :aria-label="t('activity.championBench.mayhemTeamStats')"
  >
    <div class="mb-0.5 flex w-full items-center justify-between gap-2">
      <span class="text-xs font-semibold">
        {{ t('activity.championBench.mayhemTeamStats') }}
      </span>
      <NSelect
        :value="selectedBand"
        @update:value="(value) => wm.mayhemWindow.setBand(value)"
        :options="bandOptions"
        size="tiny"
        class="max-w-32"
        :aria-label="t('activity.championBench.mayhemTierLabel')"
      />
    </div>

    <div
      v-for="member in team"
      :key="member.cellId"
      class="border-la-line/16 bg-la-card-soft flex min-w-0 items-center gap-1.5 rounded border border-solid px-1.5 py-1"
      :class="{ 'border-la-accent!': member.isLocal }"
      :title="
        stats[member.championId]?.date
          ? t('activity.championBench.mayhemSampleBasis', { date: stats[member.championId].date })
          : undefined
      "
      role="listitem"
    >
      <ChampionIcon :champion-id="member.championId" class="size-6 rounded-sm" />
      <div class="flex flex-col leading-tight">
        <span class="text-xs font-medium">{{ resources.champions.name(member.championId) }}</span>
        <span class="text-la-fg/65 flex items-center gap-1 text-[10px] tabular-nums">
          <template v-if="stats[member.championId]">
            <span v-if="stats[member.championId].winRate !== null">
              {{ percent(stats[member.championId].winRate) }}
            </span>
            <strong
              v-if="stats[member.championId].grade"
              class="text-la-link"
              :title="
                t('activity.championBench.mayhemGrade', { grade: stats[member.championId].grade })
              "
              >{{ stats[member.championId].grade }}</strong
            >
            <span v-if="stats[member.championId].rank > 0">
              <template
                v-if="stats[member.championId].winRate !== null || stats[member.championId].grade"
                >·
              </template>
              {{ t('activity.championBench.mayhemRank', { rank: stats[member.championId].rank }) }}
            </span>
          </template>
          <template v-else>{{ t('activity.championBench.mayhemStatsUnavailable') }}</template>
        </span>
        <span v-if="stats[member.championId]" class="text-la-fg/45 text-[9px]">
          {{ t(`activity.championBench.mayhemSource.${stats[member.championId].source}`) }}
          ·
          {{ t(`activity.championBench.mayhemTier.${stats[member.championId].band ?? 'all'}`) }}
          <template v-if="stats[member.championId].lowSample">
            · {{ t('activity.championBench.mayhemLowSample') }}</template
          >
        </span>
      </div>
      <span v-if="member.isLocal" class="text-la-link text-[9px]">
        {{ t('activity.championBench.mayhemYou') }}
      </span>
    </div>

    <MayhemRecommendations
      v-if="leagueClient.champSelect.currentChampion"
      class="w-full"
      :champion-id="leagueClient.champSelect.currentChampion"
      :band="selectedBand === 'all' ? null : selectedBand"
      :max-augments="5"
    />
  </div>
</template>

<script setup lang="ts">
import ChampionIcon from '@renderer-shared/components/widgets/ChampionIcon.vue'
import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import { useInstance } from '@renderer-shared/shards'
import { WindowManagerRenderer } from '@renderer-shared/shards/window-manager'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { useTranslation } from 'i18next-vue'
import { NSelect } from 'naive-ui'
import { computed } from 'vue'

import MayhemRecommendations from './MayhemRecommendations.vue'
import type { MayhemChampionStats } from './useQq101MayhemStats'

const { t } = useTranslation()
const resources = useAkariResourceProvider()
const leagueClient = useLeagueClientStore()
const wm = useInstance(WindowManagerRenderer)
defineProps<{
  team: { cellId: number; championId: number; isLocal: boolean }[]
  stats: Record<number, MayhemChampionStats>
  enabled: boolean
  selectedBand: 'all' | 'casual' | 'mid' | 'high'
}>()
const bandOptions = computed(() => [
  { label: t('activity.championBench.mayhemTier.all'), value: 'all' },
  { label: t('activity.championBench.mayhemTier.casual'), value: 'casual' },
  { label: t('activity.championBench.mayhemTier.mid'), value: 'mid' },
  { label: t('activity.championBench.mayhemTier.high'), value: 'high' }
])

const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`)
</script>
