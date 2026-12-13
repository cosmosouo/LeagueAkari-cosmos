import { useInstance } from '@renderer-shared/shards'
import { LoggerRenderer } from '@renderer-shared/shards/logger'
import { ChampionDataRenderer } from '@secondary-window/shards/champion-data'
import { OpggChampionDataLoader } from '@secondary-window/shards/champion-data/opgg/data-loader'
import { useChampionDataStore } from '@secondary-window/shards/champion-data/store'
import {
  type AramhexAugmentStats,
  type AramhexBand,
  AramhexDataSource,
  type AramhexDestinyItems
} from '@shared/data-sources/aramhex'
import { Qq101DataSource } from '@shared/data-sources/qq101'
import type { OpggAramMayhemChampionAugment } from '@shared/types/opgg'
import { type ComputedRef, computed, onScopeDispose, ref, shallowRef, watch } from 'vue'

import {
  type Qq101MayhemDetails,
  createMayhemAugmentRecommendations
} from './augment-recommendations'

interface Build {
  itemIds: number[]
  winRate: number
}

interface SkillPlan {
  order: string[]
  winRate: number
}

function byWinRate<T extends { winRate: number }>(rows: T[]) {
  return rows
    .filter((row) => row.winRate >= 0 && row.winRate <= 1)
    .sort((a, b) => b.winRate - a.winRate)
    .slice(0, 3)
}

export function useMayhemRecommendations(
  championId: ComputedRef<number>,
  band: ComputedRef<AramhexBand | null>,
  inGame = false
) {
  const { api } = useInstance(ChampionDataRenderer)
  const store = useChampionDataStore()
  const logger = useInstance(LoggerRenderer)
  const qq101 = new Qq101DataSource(api.qq101)
  const opgg = new OpggChampionDataLoader(api.opgg, logger)
  const aramhex = new AramhexDataSource()
  const official = shallowRef<Qq101MayhemDetails | null>(null)
  const tiers = shallowRef<OpggAramMayhemChampionAugment[]>([])
  const rates = shallowRef<AramhexAugmentStats[]>([])
  const version = ref('')
  const builds = shallowRef<Build[]>([])
  const skills = shallowRef<SkillPlan[]>([])
  const buildSource = ref<'qq101' | 'aramhex' | 'opgg'>('qq101')
  const skillSource = ref<'qq101' | 'opgg'>('qq101')
  const destiny = shallowRef<AramhexDestinyItems | null>(null)
  const destinyLoading = ref(false)
  let destinyRequest: AbortController | undefined
  onScopeDispose(() => destinyRequest?.abort())
  const loading = ref(false)
  const retry = ref(0)

  const recommendations = computed(() =>
    createMayhemAugmentRecommendations(championId.value, rates.value, official.value, tiers.value)
  )

  watch(
    [championId, band, retry],
    async ([id, selected], _, cleanup) => {
      const controller = new AbortController()
      const { signal } = controller
      cleanup(() => controller.abort())
      rates.value = []
      version.value = ''
      if (id <= 0) return

      try {
        const result = await aramhex.loadAugments(id, selected, signal)
        if (signal.aborted) return
        rates.value = result.rows
        version.value = result.version.snapshotAt
      } catch (error) {
        if (!signal.aborted) logger.warn('Mayhem', 'AramHex augment rates unavailable', error)
      }
    },
    { immediate: true }
  )

  watch([championId, band], () => {
    destinyRequest?.abort()
    destinyLoading.value = false
    destiny.value = null
  })

  const loadDestiny = async () => {
    if (destiny.value || destinyLoading.value || !championId.value) return
    const id = championId.value
    const selected = band.value
    const request = new AbortController()
    destinyRequest = request
    destinyLoading.value = true
    try {
      const result = await aramhex.loadDestinyItems(id, selected, request.signal)
      if (!request.signal.aborted) {
        destiny.value = { ...result.data, items: byWinRate(result.data.items) }
      }
    } catch (error) {
      if (!request.signal.aborted) logger.warn('Mayhem', 'Destiny items unavailable', error)
    } finally {
      if (!request.signal.aborted) destinyLoading.value = false
    }
  }

  watch(
    [
      championId,
      () => store.sourceStates.qq101.canRequest,
      () => store.sourceStates.opgg.canRequest,
      retry
    ],
    async ([id, use101, useOpgg], _, cleanup) => {
      const controller = new AbortController()
      const { signal } = controller
      cleanup(() => controller.abort())
      official.value = null
      tiers.value = []
      builds.value = []
      skills.value = []
      buildSource.value = 'qq101'
      skillSource.value = 'qq101'
      loading.value = id > 0
      if (id <= 0) return

      if (useOpgg) {
        void api.opgg
          .getAramMayhemChampionAugments(id, { signal })
          .then(({ data }) => {
            if (!signal.aborted) tiers.value = data.data
          })
          .catch((error) => {
            if (!signal.aborted) logger.warn('Mayhem', 'OP.GG augment tiers unavailable', error)
          })
      }

      try {
        if (use101) {
          const data = await qq101.getMayhemDetails(id, { signal }).catch((error) => {
            if (!signal.aborted) logger.warn('Mayhem', 'QQ101 details unavailable', error)
            return null
          })
          if (signal.aborted) return
          official.value = data
          if (data) {
            builds.value = byWinRate(data.builds.length ? data.builds : data.core)
            skills.value = byWinRate(
              data.skillOrders
                .flatMap((skill) =>
                  (skill.plans.length ? skill.plans : [skill]).map((plan) => ({
                    order: plan.abilityCodes
                      .map((code) => ['', 'Q', 'W', 'E', 'R'][code])
                      .filter(Boolean),
                    winRate: plan.winRate
                  }))
                )
                .filter((plan) => plan.order.length)
            )
          }
        }
        if (!inGame) return

        if (useOpgg && (!builds.value.length || !skills.value.length)) {
          const reference = await opgg.loadMayhemBuild(id, signal)
          if (signal.aborted) return
          const data = reference?.champion.response.data
          if (data && !builds.value.length) {
            builds.value = byWinRate(
              data.core_items.map((row) => ({ itemIds: row.ids, winRate: row.win / row.play }))
            )
            buildSource.value = 'opgg'
          }
          if (data && !skills.value.length) {
            const plans = data.skills.length
              ? data.skills
              : data.skill_masteries.flatMap((row) => row.builds)
            skills.value = byWinRate(
              plans.map((row) => ({ order: row.order, winRate: row.win / row.play }))
            )
            skillSource.value = 'opgg'
          }
        }
        if (!builds.value.length) {
          const fallback = await aramhex.loadCoreBuilds(id, signal)
          if (signal.aborted) return
          builds.value = byWinRate(fallback.builds)
          buildSource.value = 'aramhex'
        }
      } catch (error) {
        if (!signal.aborted) logger.warn('Mayhem', 'Build reference unavailable', error)
      } finally {
        if (!signal.aborted) loading.value = false
      }
    },
    { immediate: true }
  )

  return {
    recommendations,
    version,
    builds,
    skills,
    buildSource,
    skillSource,
    destiny,
    destinyLoading,
    loadDestiny,
    loading,
    refresh: () => retry.value++
  }
}
