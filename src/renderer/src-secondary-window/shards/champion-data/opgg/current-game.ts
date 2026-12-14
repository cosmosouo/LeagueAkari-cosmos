import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import type { OpggChampionDataQuery } from '@shared/types/champion-data/opgg'
import type { OpggRankedPosition } from '@shared/types/opgg'
import _ from 'lodash'
import { type ComputedRef, computed, onScopeDispose, watch } from 'vue'

import {
  type CurrentGameInput,
  type RecommendedLoadout,
  loadoutStatus,
  recommended,
  toSummonerSpellsConfig
} from '../source-contract'
import { useChampionDataStore } from '../store'
import type { OpggChampionDataController } from './data-controller'
import { buildOpggItemSet } from './loadout-executor'

const modes: Partial<Record<string, OpggChampionDataQuery['mode']>> = {
  CLASSIC: 'ranked',
  ARAM: 'aram',
  KIWI: 'aram_mayhem',
  CHERRY: 'arena',
  NEXUSBLITZ: 'nexus_blitz',
  URF: 'urf',
  ARURF: 'urf'
}
const positions: Partial<Record<string, OpggRankedPosition>> = {
  top: 'top',
  jungle: 'jungle',
  middle: 'mid',
  bottom: 'adc',
  utility: 'support'
}

export function useOpggCurrentGame(
  input: ComputedRef<CurrentGameInput | null>,
  pages: OpggChampionDataController
) {
  const store = useChampionDataStore()
  const client = useLeagueClientStore()
  const enabled = computed(() => store.sourceStates.opgg.canRequest)

  const request = computed(() => {
    const game = input.value
    if (!game || !enabled.value) {
      return null
    }

    const mode = game.gameMode === 'CLASSIC' && game.queueId === 440 ? 'flex' : modes[game.gameMode]
    if (!mode) {
      return null
    }

    const position = positions[game.assignedPosition]
    const query: OpggChampionDataQuery = {
      championId: game.championId,
      mode,
      position: position ?? 'top',
      version: null,
      ...store.settings.automation.opgg
    }

    return {
      query,
      reason: game.gameMode === 'CLASSIC' && !position ? ('missing-position' as const) : null
    }
  })

  onScopeDispose(() => pages.removeCurrentGamePage())

  watch(
    request,
    (next) => {
      if (next) {
        void pages.syncCurrentGamePage(next.query, next.reason)
      } else {
        pages.removeCurrentGamePage()
      }
    },
    { immediate: true }
  )

  return (): RecommendedLoadout => {
    if (!enabled.value) {
      return loadoutStatus('source-unavailable')
    }

    if (!input.value) {
      return loadoutStatus('empty')
    }

    const desired = request.value
    if (!desired) {
      return loadoutStatus('unsupported-mode')
    }

    if (desired.reason) {
      return loadoutStatus(desired.reason)
    }

    const page = pages.currentGamePage
    if (!page || !_.isEqual(page.currentGame?.requestedQuery, desired.query)) {
      return loadoutStatus('loading')
    }

    if (page.status === 'error') {
      return loadoutStatus('load-error', page.error ?? undefined)
    }

    if (page.status === 'loading') {
      return loadoutStatus('loading')
    }

    if (page.status === 'idle' || page.stale) {
      return loadoutStatus('idle')
    }

    const details = page.champion
    const build = details?.kind === 'aram_mayhem' ? details.build?.details : details
    const spells =
      build && 'summonerSpells' in build && build.summonerSpells.length > 0
        ? toSummonerSpellsConfig(build.summonerSpells[0].spellIds)
        : undefined
    const itemSet =
      build?.itemSet && page.query.championId
        ? buildOpggItemSet(
            page.query,
            page.version,
            client.gameData.championName(page.query.championId),
            build.itemSet.groups
          )
        : undefined

    return {
      queryKey: JSON.stringify(desired.query),
      runes:
        desired.query.mode === 'arena' || desired.query.mode === 'aram_mayhem'
          ? { status: 'unsupported-mode' }
          : recommended(pages.getRecommendedRunes()),
      summonerSpells:
        desired.query.mode === 'arena' ? { status: 'unsupported-mode' } : recommended(spells),
      itemSet: recommended(itemSet)
    }
  }
}
