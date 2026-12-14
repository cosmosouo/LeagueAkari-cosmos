import { useInstance } from '@renderer-shared/shards'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { LoggerRenderer } from '@renderer-shared/shards/logger'
import { ChampionDataRenderer } from '@secondary-window/shards/champion-data'
import { OpggChampionDataLoader } from '@secondary-window/shards/champion-data/opgg/data-loader'
import { useChampionDataStore } from '@secondary-window/shards/champion-data/store'
import { projectOverview } from '@shared/data-adapter/opgg/projection'
import { championDataModeForGameMode } from '@shared/lan-mobile'
import type { OpggChampionDataQuery } from '@shared/types/champion-data/opgg'
import type { OpggChampionDataMode } from '@shared/types/opgg'
import { computed, onScopeDispose, shallowRef, watch } from 'vue'

export function useOpggChampionRanks() {
  const championData = useInstance(ChampionDataRenderer)
  const championDataStore = useChampionDataStore()
  const leagueClientStore = useLeagueClientStore()
  const logger = useInstance(LoggerRenderer)
  const loader = new OpggChampionDataLoader(championData.api.opgg, logger)
  const ranks = shallowRef<Record<number, number>>({})
  let controller: AbortController | null = null
  let generation = 0

  const mode = computed(() => {
    const session = leagueClientStore.gameflow.session
    const queue = session?.gameData.queue
    return championDataModeForGameMode(
      session?.map?.gameMode === 'KIWI' || queue?.id === 2400 ? 'KIWI' : (queue?.gameMode ?? '')
    ) as OpggChampionDataMode | null
  })

  const query = computed<OpggChampionDataQuery | null>(() => {
    if (
      leagueClientStore.gameflow.phase !== 'ChampSelect' ||
      !leagueClientStore.champSelect.session?.benchEnabled ||
      !mode.value ||
      !championDataStore.sourceStates.opgg.canRequest
    ) {
      return null
    }

    const preferences = championDataStore.settings.opggPreferences
    return {
      championId: null,
      mode: mode.value,
      position: preferences.position,
      region: preferences.region,
      tier: preferences.tier,
      version: null
    }
  })

  watch(
    () => JSON.stringify(query.value),
    async () => {
      const currentGeneration = ++generation
      controller?.abort()
      ranks.value = {}

      const currentQuery = query.value
      if (!currentQuery) return

      const request = new AbortController()
      controller = request

      try {
        const resolved = await loader.resolveTarget(currentQuery, request.signal, false)
        if (request.signal.aborted) return

        const overview = await loader.loadOverview(resolved.target, request.signal)
        if (request.signal.aborted || currentGeneration !== generation) return

        const projected = projectOverview(overview, currentQuery.position)
        const result: Record<number, number> = {}
        for (const champion of projected) {
          if (
            champion.rank !== null &&
            champion.rank > 0 &&
            result[champion.championId] === undefined
          ) {
            result[champion.championId] = champion.rank
          }
        }

        ranks.value = result
      } catch {
        if (!request.signal.aborted) {
          logger.warn('opgg-champion-ranks', 'Could not load OP.GG champion ranks')
        }
      } finally {
        if (controller === request) controller = null
      }
    },
    { immediate: true }
  )

  onScopeDispose(() => {
    generation++
    controller?.abort()
  })

  return { ranks, mode }
}
