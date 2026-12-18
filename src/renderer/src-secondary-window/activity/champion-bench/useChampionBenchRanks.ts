import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import { useInstance } from '@renderer-shared/shards'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { LoggerRenderer } from '@renderer-shared/shards/logger'
import { projectRankings } from '@secondary-window/qq101/rankings'
import { ChampionDataRenderer } from '@secondary-window/shards/champion-data'
import { OpggChampionDataLoader } from '@secondary-window/shards/champion-data/opgg/data-loader'
import { Qq101ChampionDataLoader } from '@secondary-window/shards/champion-data/qq101/data-loader'
import { useChampionDataStore } from '@secondary-window/shards/champion-data/store'
import { projectOverview } from '@shared/data-adapter/opgg/projection'
import { Qq101DataSource } from '@shared/data-sources/qq101'
import { championDataModeForGameMode } from '@shared/lan-mobile'
import type { OpggChampionDataQuery } from '@shared/types/champion-data/opgg'
import type { OpggChampionDataMode } from '@shared/types/opgg'
import { type ComputedRef, computed, onScopeDispose, shallowRef, watch } from 'vue'

import type { BenchChampionRank } from './types'

export function useChampionBenchRanks(championIds: ComputedRef<readonly number[]>) {
  const resources = useAkariResourceProvider()
  const championData = useInstance(ChampionDataRenderer)
  const championDataStore = useChampionDataStore()
  const leagueClientStore = useLeagueClientStore()
  const logger = useInstance(LoggerRenderer)
  const qq101Source = new Qq101DataSource(championData.api.qq101)
  const qq101Loader = new Qq101ChampionDataLoader(qq101Source)
  const opggLoader = new OpggChampionDataLoader(championData.api.opgg, logger)
  const ranks = shallowRef<Record<number, BenchChampionRank>>({})
  let controller: AbortController | null = null
  let generation = 0

  const mode = computed(() => {
    const session = leagueClientStore.gameflow.session
    const queue = session?.gameData.queue
    const gameMode =
      session?.map?.gameMode === 'KIWI' || queue?.id === 2400 ? 'KIWI' : (queue?.gameMode ?? '')
    return championDataModeForGameMode(gameMode) as OpggChampionDataMode | null
  })

  const qq101Mode = computed(() => {
    if (mode.value === 'ranked' || mode.value === 'aram') {
      return mode.value
    }

    return null
  })

  const canLoad = computed(
    () =>
      leagueClientStore.gameflow.phase === 'ChampSelect' &&
      Boolean(leagueClientStore.champSelect.session?.benchEnabled) &&
      mode.value !== null &&
      // The Mayhem stats hook owns KIWI and already falls back QQ101 -> OP.GG -> AramHex.
      mode.value !== 'aram_mayhem'
  )

  const watchKey = computed(() =>
    JSON.stringify({
      canLoad: canLoad.value,
      mode: mode.value,
      ids: championIds.value,
      qq101: championDataStore.sourceStates.qq101.canRequest,
      opgg: championDataStore.sourceStates.opgg.canRequest,
      qq101Preferences: championDataStore.settings.qq101Preferences,
      opggPreferences: championDataStore.settings.opggPreferences
    })
  )

  watch(
    watchKey,
    async () => {
      const currentGeneration = ++generation
      controller?.abort()
      ranks.value = {}

      if (!canLoad.value || !mode.value) return

      const request = new AbortController()
      controller = request
      const signal = request.signal
      const result: Record<number, BenchChampionRank> = {}

      if (qq101Mode.value && championDataStore.sourceStates.qq101.canRequest) {
        try {
          const preferences = championDataStore.settings.qq101Preferences
          const resolved = await qq101Loader.resolveQuery(
            {
              mode: qq101Mode.value,
              position: preferences.position,
              patch: null,
              tier: preferences.tier
            },
            signal
          )
          const overview = await qq101Loader.loadOverview(resolved.query, signal)
          signal.throwIfAborted()
          if (currentGeneration !== generation) return

          for (const row of projectRankings(overview, 'all', resources)) {
            if (row.kind !== 'champion' || !row.rank || row.rank <= 0) continue
            const championId = row.ids[0]
            if (result[championId] && result[championId].rank <= row.rank) continue

            result[championId] = {
              rank: row.rank,
              ...(row.tier ? { grade: row.tier } : {}),
              source: 'qq101',
              ...(row.winRate !== null ? { winRate: row.winRate } : {})
            }
          }
          ranks.value = { ...result }
        } catch (error) {
          if (!signal.aborted) {
            logger.warn('champion-bench-ranks', 'Could not load QQ101 champion ranks', error)
          }
        }
      }

      if (
        signal.aborted ||
        currentGeneration !== generation ||
        !championDataStore.sourceStates.opgg.canRequest
      ) {
        return
      }

      const trackedIds = championIds.value
      const needsOpgg =
        trackedIds.length === 0 || trackedIds.some((championId) => result[championId] === undefined)
      if (!needsOpgg) return

      try {
        const preferences = championDataStore.settings.opggPreferences
        const query: OpggChampionDataQuery = {
          championId: null,
          mode: mode.value,
          position: preferences.position,
          region: preferences.region,
          tier: preferences.tier,
          version: null
        }
        const resolved = await opggLoader.resolveTarget(query, signal, false)
        if (signal.aborted) return

        const overview = await opggLoader.loadOverview(resolved.target, signal)
        if (signal.aborted || currentGeneration !== generation) return

        for (const champion of projectOverview(overview, query.position)) {
          if (champion.rank === null || champion.rank <= 0 || result[champion.championId]) {
            continue
          }

          result[champion.championId] = {
            rank: champion.rank,
            ...(champion.tier !== null ? { grade: `T${champion.tier}` } : {}),
            source: 'opgg',
            ...(champion.winRate !== null ? { winRate: champion.winRate } : {})
          }
        }

        ranks.value = { ...result }
      } catch (error) {
        if (!signal.aborted) {
          logger.warn('champion-bench-ranks', 'Could not load OP.GG champion ranks', error)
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
