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
  winRate: number | null
  rank: number
  grade: string
  date: string
  source: 'qq101' | 'opgg' | 'aramhex'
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
      () => championDataStore.sourceStates.qq101.canRequest,
      () => championDataStore.sourceStates.opgg.canRequest
    ],
    async ([shouldLoad, selectedTier, , canRequestQq101, canRequestOpgg], _, cleanup) => {
      const ids = championIds.value
      if (!shouldLoad || ids.length === 0) {
        stats.value = {}
        return
      }

      const request = new AbortController()
      cleanup(() => request.abort())
      const nextStats: Record<number, MayhemChampionStats> = {}
      const missing = () => ids.filter((championId) => !nextStats[championId])
      const publish = () => {
        if (!request.signal.aborted) stats.value = { ...nextStats }
      }

      const loadQq101 = async () => {
        try {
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
              if (nextStats[championId]) continue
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
          publish()
        } catch (error) {
          if (!request.signal.aborted) {
            logger.warn(
              'qq101-mayhem-champion-stats',
              'Could not load QQ101 Mayhem champion statistics',
              error
            )
          }
        }
      }

      const loadOpgg = async () => {
        if (!canRequestOpgg || !missing().length) return

        try {
          const response = await championData.api.opgg.getAramMayhemTiers({
            signal: request.signal
          })
          if (request.signal.aborted) return

          for (const championId of missing()) {
            const row = response.data.data.find((entry) => entry.champion_id === championId)
            if (!row || row.rank <= 0) continue

            nextStats[championId] = {
              championId,
              winRate: null,
              rank: row.rank,
              grade: Number.isFinite(row.tier) ? `T${row.tier}` : '',
              date: '',
              source: 'opgg',
              band: null,
              lowSample: false
            }
          }
          publish()
        } catch (error) {
          if (!request.signal.aborted) {
            logger.warn(
              'opgg-mayhem-champion-stats',
              'Could not load OP.GG Mayhem champion statistics',
              error
            )
          }
        }
      }

      const putAramhexRows = (
        rows: Awaited<ReturnType<AramhexDataSource['loadHeroes']>>['rows'],
        version: string,
        requestedBand: AramhexBand | null
      ) => {
        for (const [key, row] of Object.entries(rows)) {
          const championId = Number(key)
          if (requestedBand !== null && row.band !== requestedBand) continue
          if (nextStats[championId]) continue

          nextStats[championId] = {
            championId: row.championId,
            winRate: row.winRate,
            rank: row.rank,
            grade: row.rank > 0 ? `T${tierAt(row.rank - 1, row.total)}` : '',
            date: version,
            source: 'aramhex',
            band: row.band,
            lowSample: row.lowSample
          }
        }
      }

      const loadAramhex = async (band: AramhexBand | null) => {
        if (!missing().length) return

        try {
          const overview = await aramhex.loadHeroes(missing(), band, request.signal)
          if (request.signal.aborted) return
          putAramhexRows(overview.rows, overview.version.snapshotAt, band)
          publish()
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

      const band = selectedTier === 'all' ? null : selectedTier
      let overallAramhex: Awaited<ReturnType<AramhexDataSource['loadHeroes']>> | null = null

      if (band !== null) {
        // Only AramHex publishes bracket-specific samples. Use them when the
        // exact bracket exists, otherwise continue through QQ101 -> OP.GG.
        try {
          overallAramhex = await aramhex.loadHeroes(ids, band, request.signal)
          if (request.signal.aborted) return
          putAramhexRows(overallAramhex.rows, overallAramhex.version.snapshotAt, band)
          publish()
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

      if (canRequestQq101 && missing().length) await loadQq101()
      await loadOpgg()

      if (missing().length) {
        if (band !== null && overallAramhex) {
          putAramhexRows(overallAramhex.rows, overallAramhex.version.snapshotAt, null)
          publish()
        }
        if (missing().length) await loadAramhex(null)
      }
    },
    { immediate: true }
  )

  return { team, stats, enabled, selectedBand }
}
