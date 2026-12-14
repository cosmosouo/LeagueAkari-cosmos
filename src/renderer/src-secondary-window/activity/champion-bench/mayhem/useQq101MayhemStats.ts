import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import { useInstance } from '@renderer-shared/shards'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { LoggerRenderer } from '@renderer-shared/shards/logger'
import { useMayhemWindowStore } from '@renderer-shared/shards/window-manager/store'
import { projectRankings, tierAt } from '@secondary-window/qq101/rankings'
import { ChampionDataRenderer } from '@secondary-window/shards/champion-data'
import { Qq101ChampionDataLoader } from '@secondary-window/shards/champion-data/qq101/data-loader'
import { useChampionDataStore } from '@secondary-window/shards/champion-data/store'
import { type AramhexBand, AramhexDataSource } from '@shared/data-sources/aramhex'
import { Qq101DataSource } from '@shared/data-sources/qq101'
import { computed, shallowRef, watch } from 'vue'

export interface MayhemChampionStats {
  championId: number
  winRate: number
  rank: number
  grade: string
  date: string
  source: 'qq101' | 'aramhex'
  band: AramhexBand | null
  lowSample: boolean
}

export function useQq101MayhemStats() {
  const resources = useAkariResourceProvider()
  const championData = useInstance(ChampionDataRenderer)
  const championDataStore = useChampionDataStore()
  const leagueClientStore = useLeagueClientStore()
  const logger = useInstance(LoggerRenderer)
  const source = new Qq101DataSource(championData.api.qq101)
  const loader = new Qq101ChampionDataLoader(source)
  const aramhex = new AramhexDataSource()
  const stats = shallowRef<Record<number, MayhemChampionStats>>({})
  const mayhem = useMayhemWindowStore()
  const selectedBand = computed(() => mayhem.settings.band)
  const team = computed(() => {
    const session = leagueClientStore.champSelect.session
    return (session?.myTeam ?? [])
      .map((member) => ({
        cellId: member.cellId,
        championId: member.championId || member.championPickIntent,
        isLocal: member.cellId === session?.localPlayerCellId
      }))
      .filter((member) => member.championId > 0)
  })
  const championIds = computed(() =>
    [
      ...new Set([
        ...team.value.map((member) => member.championId),
        ...(leagueClientStore.champSelect.session?.benchChampions ?? []).map(
          (entry) => entry.championId
        ),
        ...leagueClientStore.lobbyTeamBuilder.champSelect.subsetChampionList
      ])
    ]
      .filter((id) => id > 0)
      .sort((a, b) => a - b)
  )

  const enabled = computed(
    () =>
      leagueClientStore.gameflow.phase === 'ChampSelect' &&
      (leagueClientStore.gameflow.session?.gameData.queue.gameMode === 'KIWI' ||
        leagueClientStore.gameflow.session?.map?.gameMode === 'KIWI' ||
        leagueClientStore.gameflow.session?.gameData.queue.id === 2400) &&
      !leagueClientStore.champSelect.session?.isSpectating
  )

  watch(
    [
      enabled,
      selectedBand,
      () => championIds.value.join(','),
      () => championDataStore.sourceStates.qq101.canRequest
    ],
    async ([shouldLoad, selectedTier, , canRequestQq101], _, cleanup) => {
      const ids = championIds.value
      if (!shouldLoad || ids.length === 0) {
        stats.value = {}
        return
      }

      const request = new AbortController()
      cleanup(() => request.abort())
      const nextStats: Record<number, MayhemChampionStats> = {}

      try {
        if (canRequestQq101) {
          const overview = await loader.loadOverview(
            { mode: 'aram_mayhem', patch: null, position: 'all', tier: 255 },
            request.signal
          )

          if (request.signal.aborted) return
          if (overview.mode === 'aram_mayhem' && overview.board === 'champions') {
            for (const champion of projectRankings(overview, 'all', resources)) {
              if (champion.winRate === null || !(champion.winRate >= 0 && champion.winRate <= 1))
                continue
              const championId = champion.ids[0]
              nextStats[championId] = {
                championId,
                winRate: champion.winRate,
                rank: champion.rank ?? 0,
                grade: champion.tier ?? '',
                date: overview.data.date,
                source: 'qq101',
                band: null,
                lowSample: false
              }
            }
          }
        }
      } catch (error) {
        if (!request.signal.aborted) {
          logger.warn(
            'qq101-mayhem-champion-stats',
            'Could not load QQ101 Mayhem champion statistics',
            error
          )
        }
      }

      if (request.signal.aborted) return
      stats.value = { ...nextStats }
      const band = selectedTier === 'all' ? null : selectedTier
      const needsAramhex =
        band !== null || ids.some((championId) => nextStats[championId] === undefined)

      if (needsAramhex) {
        try {
          const overview = await aramhex.loadHeroes(ids, band, request.signal)
          if (request.signal.aborted) return

          for (const [championId, row] of Object.entries(overview.rows)) {
            if (row.band !== null || !nextStats[Number(championId)]) {
              nextStats[Number(championId)] = {
                championId: row.championId,
                winRate: row.winRate,
                rank: row.rank,
                grade: row.rank > 0 ? `T${tierAt(row.rank - 1, row.total)}` : '',
                date: overview.version.snapshotAt,
                source: 'aramhex',
                band: row.band,
                lowSample: row.lowSample
              }
            }
          }
        } catch (error) {
          if (!request.signal.aborted) {
            logger.warn(
              'aramhex-mayhem-champion-stats',
              'Could not load AramHex Mayhem statistics',
              error
            )
          }
        }
      }

      if (!request.signal.aborted) stats.value = nextStats
    },
    { immediate: true }
  )

  return { team, stats, enabled, selectedBand }
}
