import { i18next } from '@renderer-shared/i18n'
import type {
  OpggChampionDataQuery,
  OpggItemSetGroup,
  OpggStandardDetails
} from '@shared/types/champion-data/opgg'
import { toRaw } from 'vue'

import type { LoadoutExecutor } from '../loadout-executor'
import type { RecommendedItemSet } from '../source-contract'
import type { OpggApplySelection, OpggRendererContext } from './context'

function translate(key: string, values: Record<string, unknown> = {}) {
  return i18next.t(`opgg.${key}`, { ns: 'renderer', ...values })
}

function loadoutName(query: OpggChampionDataQuery, championName: string, includeMode = false) {
  let name = `[${i18next.t('appName', { ns: 'common' })}] ${championName}`

  if (includeMode) {
    name += ` - ${translate(`filters.modes.${query.mode}`)}`
  }

  if (query.mode === 'ranked' || query.mode === 'flex') {
    name += ` - ${translate(`filters.positions.${query.position}`)}`
  }

  return name
}

export function buildOpggItemSet(
  query: OpggChampionDataQuery,
  version: string | null,
  championName: string,
  groups: OpggItemSetGroup[]
): RecommendedItemSet {
  const keys = {
    starter: 'starterItem',
    boots: 'bootsDesc',
    prism: 'prismItemsDesc',
    core: 'coreItem',
    last: 'itemsDesc'
  }

  return {
    uid: `akari1-${query.championId}-${query.mode}-${query.region}-${query.tier}-${query.position}-${version ?? '_'}`,
    title: loadoutName(query, championName, true),
    groups: groups.map((group) => ({
      title: translate(`champion.${keys[group.kind]}`, {
        index: group.index,
        pickRate: group.pickRate == null ? '-' : (group.pickRate * 100).toFixed(2)
      }),
      itemIds: group.items
    }))
  }
}

export class OpggLoadoutExecutor {
  constructor(
    private readonly _context: OpggRendererContext,
    private readonly _commands: LoadoutExecutor
  ) {}

  async apply(request: OpggApplySelection) {
    const { state, leagueClient } = this._context
    const current = state.snapshot
    const page = current.pages[request.pageId]

    if (
      !this._context.canRequest ||
      !page ||
      page.status !== 'ready' ||
      page.stale ||
      !page.champion ||
      !page.query.championId
    ) {
      throw new Error('OP.GG champion data is not ready')
    }

    if (!leagueClient.isConnected) {
      throw new Error('League Client is disconnected')
    }

    const details = structuredClone(toRaw(page.champion))
    const championName = leagueClient.gameData.championName(page.query.championId)

    if (request.kind === 'runes') {
      if (details.kind === 'arena' || details.kind === 'aram_mayhem') {
        throw new Error('This mode does not provide rune pages')
      }

      const runes = details.runes.find((item) => item.recommendationId === request.recommendationId)

      if (!runes) {
        throw new Error('Rune recommendation does not exist')
      }

      await this._applyRunes(loadoutName(page.query, championName), runes)
    } else if (request.kind === 'spells') {
      const spellDetails =
        details.kind === 'aram_mayhem'
          ? details.build?.details
          : details.kind === 'arena'
            ? null
            : details

      if (!spellDetails || !('summonerSpells' in spellDetails)) {
        throw new Error('This mode does not provide summoner spell recommendations')
      }

      const spells = spellDetails.summonerSpells.find(
        (item) => item.recommendationId === request.recommendationId
      )

      if (!spells) {
        throw new Error('Summoner spell recommendation does not exist')
      }

      await this._applySpells(spells.spellIds)
    } else {
      const buildDetails = details.kind === 'aram_mayhem' ? details.build?.details : details

      if (
        !buildDetails?.itemSet ||
        request.recommendationId !== buildDetails.itemSet.recommendationId
      ) {
        throw new Error('Item set recommendation does not exist')
      }

      await this._commands.setItemSet(
        buildOpggItemSet(page.query, page.version, championName, buildDetails.itemSet.groups)
      )
    }
  }

  private async _applyRunes(name: string, runes: OpggStandardDetails['runes'][number]) {
    const created = await this._commands.setRunes(
      {
        primaryStyleId: runes.primaryStyleId,
        subStyleId: runes.secondaryStyleId,
        selectedPerkIds: [...runes.primaryRuneIds, ...runes.secondaryRuneIds, ...runes.statShardIds]
      },
      name
    )
    await this._commands.sendChat(
      translate('view.runesSet', {
        name,
        action: translate(created ? 'view.create' : 'view.replace')
      })
    )
  }

  private async _applySpells([first, second]: [number, number]) {
    const { spell1Id, spell2Id } = await this._commands.setSummonerSpells({
      spell1Id: first,
      spell2Id: second
    })
    const spells = this._context.leagueClient.gameData.summonerSpells

    await this._commands.sendChat(
      translate('view.spellsSet', {
        spell1: spells[spell1Id]?.name ?? spell1Id,
        spell2: spells[spell2Id]?.name ?? spell2Id
      })
    )
  }
}
