import { i18next } from '@renderer-shared/i18n'
import { useInstance } from '@renderer-shared/shards'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { LoggerRenderer } from '@renderer-shared/shards/logger'
import { type AramhexCoreBuild, AramhexDataSource } from '@shared/data-sources/aramhex'
import { formatError } from '@shared/utils/errors'
import { type ComputedRef, computed, onScopeDispose, shallowRef, watch } from 'vue'

import {
  type CurrentGameInput,
  type RecommendedItemSet,
  type RecommendedLoadout,
  loadoutStatus
} from '../source-contract'

type CoreBuildState =
  | { status: 'idle' | 'loading' | 'empty'; builds: AramhexCoreBuild[] }
  | { status: 'ready'; builds: AramhexCoreBuild[] }
  | { status: 'error'; builds: AramhexCoreBuild[]; message: string }

function buildAramhexItemSet(
  championId: number,
  championName: string,
  builds: readonly AramhexCoreBuild[]
): RecommendedItemSet | null {
  const rows = builds
    .filter((row) => row.itemIds.length > 0 && row.winRate >= 0 && row.winRate <= 1)
    .sort((a, b) => b.winRate - a.winRate)
    .slice(0, 3)

  if (!rows.length) {
    return null
  }

  return {
    uid: `akari1-aramhex-${championId}`,
    title: `[${i18next.t('common:appName')}] ${championName} - ${i18next.t('qq101.modes.aram_mayhem')}`,
    groups: rows.map((row, index) => ({
      title: `${i18next.t('qq101.details.core')} #${index + 1}`,
      itemIds: row.itemIds
    }))
  }
}

export function useAramhexCurrentGame(
  input: ComputedRef<CurrentGameInput | null>,
  dataSource: Pick<AramhexDataSource, 'loadCoreBuilds'> = new AramhexDataSource()
) {
  const logger = useInstance(LoggerRenderer)
  const client = useLeagueClientStore()
  const state = shallowRef<CoreBuildState>({ status: 'idle', builds: [] })
  let request: AbortController | null = null

  const target = computed(() => {
    const game = input.value
    return game && game.gameMode === 'KIWI' && game.championId > 0 ? game : null
  })

  const queryKey = computed(() =>
    target.value
      ? `${target.value.championId}:${target.value.gameMode}:${target.value.queueId}`
      : ''
  )

  watch(
    queryKey,
    async (key, _, cleanup) => {
      if (!key) {
        request = null
        state.value = { status: 'idle', builds: [] }
        return
      }

      const championId = target.value?.championId
      if (!championId) {
        state.value = { status: 'idle', builds: [] }
        return
      }

      const controller = new AbortController()
      request = controller
      cleanup(() => controller.abort())
      state.value = { status: 'loading', builds: [] }

      try {
        const result = await dataSource.loadCoreBuilds(championId, controller.signal)
        if (controller.signal.aborted) return
        state.value = {
          status: result.builds.length ? 'ready' : 'empty',
          builds: result.builds
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = formatError(error)
          logger.warn('champion-data-aramhex', 'Could not load AramHex core builds', message)
          state.value = { status: 'error', builds: [], message }
        }
      }
    },
    { immediate: true }
  )

  onScopeDispose(() => {
    request?.abort()
    request = null
  })

  return (): RecommendedLoadout => {
    const game = input.value
    if (!game) {
      return loadoutStatus('empty')
    }

    if (game.gameMode !== 'KIWI') {
      return loadoutStatus('unsupported-mode')
    }

    const runes = { status: 'unsupported-mode' as const }
    const summonerSpells = { status: 'unsupported-mode' as const }
    const current = state.value

    if (current.status === 'idle' || current.status === 'loading') {
      return { queryKey: queryKey.value, runes, summonerSpells, itemSet: { status: 'loading' } }
    }

    if (current.status === 'error') {
      return {
        queryKey: queryKey.value,
        runes,
        summonerSpells,
        itemSet: { status: 'load-error', error: current.message }
      }
    }

    const itemSet = buildAramhexItemSet(
      game.championId,
      client.gameData.championName(game.championId),
      current.builds
    )

    return {
      queryKey: queryKey.value,
      runes,
      summonerSpells,
      itemSet: itemSet ? { status: 'ready', value: itemSet } : { status: 'empty' }
    }
  }
}
