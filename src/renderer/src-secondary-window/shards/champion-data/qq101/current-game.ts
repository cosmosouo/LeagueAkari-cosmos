import { i18next } from '@renderer-shared/i18n'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import _ from 'lodash'
import { type ComputedRef, computed, onScopeDispose, watch } from 'vue'

import {
  type CurrentGameInput,
  type Recommendation,
  type RecommendedLoadout,
  loadoutStatus,
  recommended,
  toSummonerSpellsConfig
} from '../source-contract'
import { useChampionDataStore } from '../store'
import { buildQq101ItemSet } from './item-set'
import type { Qq101PagesController } from './pages-controller'
import type { Qq101CurrentGameQuery, Qq101Section } from './types'

const positions: Partial<Record<string, string>> = {
  top: 'TOP',
  jungle: 'JUNGLE',
  middle: 'MIDDLE',
  bottom: 'BOTTOM',
  utility: 'SUPPORT'
}

function sectionRecommendation<T, R>(
  section: Qq101Section<T>,
  select: (data: T) => R | undefined
): Recommendation<R> {
  if (section.status === 'ready') {
    return recommended(select(section.data))
  }

  if (section.status === 'error') {
    return { status: 'load-error', error: section.message }
  }

  return { status: section.status === 'empty' ? 'empty' : 'loading' }
}

export function useQq101CurrentGame(
  input: ComputedRef<CurrentGameInput | null>,
  pages: Qq101PagesController
) {
  const store = useChampionDataStore()
  const client = useLeagueClientStore()
  const enabled = computed(() => store.sourceStates.qq101.canRequest)

  const request = computed(() => {
    const game = input.value
    if (!game || !enabled.value) {
      return null
    }

    let query: Qq101CurrentGameQuery
    if (game.gameMode === 'KIWI') {
      query = { mode: 'aram_mayhem' }
    } else if (game.gameMode === 'CLASSIC') {
      query = {
        mode: 'ranked',
        tier: store.settings.automation.qq101.tier,
        position: positions[game.assignedPosition] ?? null
      }
    } else {
      return null
    }

    return {
      championId: game.championId,
      query,
      reason: query.mode === 'ranked' && !query.position ? ('missing-position' as const) : null
    }
  })

  onScopeDispose(() => pages.removeCurrentGamePage())

  watch(
    request,
    (next) => {
      if (next) {
        void pages.syncCurrentGamePage(next.championId, next.query, next.reason)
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
    if (
      !page ||
      page.championId !== desired.championId ||
      !_.isEqual(page.currentGame?.requestedQuery, desired.query)
    ) {
      return loadoutStatus('loading')
    }

    if (page.modeChange.status === 'error') {
      return loadoutStatus('load-error', page.modeChange.message)
    }

    const view = page.view
    if (!view || view.mode !== desired.query.mode || page.modeChange.status === 'loading') {
      return loadoutStatus('loading')
    }

    const queryKey = JSON.stringify(desired)
    const getItemSet = () =>
      buildQq101ItemSet(view, client.gameData.championName(view.championId), (key, values) =>
        i18next.t(key, values)
      ) ?? undefined

    if (view.mode === 'aram_mayhem') {
      return {
        queryKey,
        runes: { status: 'unsupported-mode' },
        summonerSpells: { status: 'unsupported-mode' },
        itemSet: sectionRecommendation(view.recommendations, getItemSet)
      }
    }

    const { sections } = view

    return {
      queryKey,
      runes: sectionRecommendation(sections.runes, () => pages.getRecommendedRunes()),
      summonerSpells: sectionRecommendation(sections.summonerSpells, (data) =>
        data.recommendations.length > 0
          ? toSummonerSpellsConfig(data.recommendations[0].summonerSpellIds)
          : undefined
      ),
      itemSet: sectionRecommendation(sections.build, getItemSet)
    }
  }
}
