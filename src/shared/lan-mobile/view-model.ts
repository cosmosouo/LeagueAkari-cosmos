import type { OpggChampionDataDetails, OpggChampionDataRow } from '@shared/types/champion-data/opgg'
import type { OpggRankedPosition } from '@shared/types/opgg'

import { mobileAssetFromPath } from './protocol'
import type { MobileAugment, MobileChampion, MobileChampionDetails, MobileResource } from './types'

export interface MobileResourceResolver {
  champion(id: number): { name: string; iconPath?: string; searchKeywords?: readonly string[] }
  item(id: number): { name: string; iconPath?: string; description?: string } | null
  perk(id: number): { name: string; iconPath?: string; description?: string } | null
  spell(id: number): { name: string; iconPath?: string; description?: string } | null
  augment(id: number): {
    name: string
    iconPath?: string
    description?: string
    rarity?: string
  }
}

const MOBILE_POSITION_BY_OPGG: Record<OpggRankedPosition, MobileChampion['position']> = {
  top: 'top',
  jungle: 'jungle',
  mid: 'middle',
  adc: 'bottom',
  support: 'utility'
}

function resource(
  id: number,
  value: { name: string; iconPath?: string; description?: string } | null
): MobileResource {
  return {
    id,
    name: value?.name ?? String(id),
    icon: mobileAssetFromPath(value?.iconPath),
    ...(value?.description ? { description: value.description } : {})
  }
}

export function mobileChampionFromOverview(
  item: OpggChampionDataRow,
  resources: MobileResourceResolver
): MobileChampion {
  const value = resources.champion(item.championId)

  return {
    ...resource(item.championId, value),
    rank: item.rank !== null && item.rank > 0 ? item.rank : null,
    tier: item.tier,
    position: item.position ? MOBILE_POSITION_BY_OPGG[item.position] : 'none',
    searchKeywords: [...(value.searchKeywords ?? [])]
  }
}

export function mobileAugmentsFromData(
  details: OpggChampionDataDetails | null,
  resources: MobileResourceResolver
): MobileAugment[] {
  if (!details) return []

  if (details.kind === 'aram_mayhem') {
    const augments = (
      details.kiwiAugmentGroups.find((group) => group.rarity === 'all')?.augments ?? []
    ).toSorted((first, second) => first.sortRanks.default - second.sortRanks.default)

    return augments.map((augment) => {
      const value = resources.augment(augment.augmentId)

      return {
        ...resource(augment.augmentId, value),
        rank: augment.sortRanks.default + 1,
        rarity: augment.rarity ?? value.rarity ?? null
      }
    })
  }

  if (details.kind !== 'arena') return []

  return Object.values(details.augmentGroups).flatMap((group) =>
    (group?.augments ?? []).map((augment, index) => {
      const value = resources.augment(augment.augmentId)
      const rarity = group?.rarity === 1 ? 'kSilver' : group?.rarity === 4 ? 'kGold' : 'kPrismatic'

      return {
        ...resource(augment.augmentId, value),
        rank: index + 1,
        rarity
      }
    })
  )
}

export function mobileChampionDetailsFromData(
  details: OpggChampionDataDetails,
  resources: MobileResourceResolver
): MobileChampionDetails {
  const summary = details.summary
  const champion = resources.champion(summary.championId)
  const itemGroups: MobileChampionDetails['items'] = []

  const addItems = (
    slot: MobileChampionDetails['items'][number]['slot'],
    recommendations: { itemIds: number[] }[]
  ) => {
    if (!recommendations.length) return
    itemGroups.push({
      slot,
      options: recommendations.map((recommendation, index) => ({
        rank: index + 1,
        items: recommendation.itemIds.map((id) => resource(id, resources.item(id)))
      }))
    })
  }

  const buildDetails = details.kind === 'aram_mayhem' ? details.build?.details : details

  const abilities = (buildDetails?.skillMasteries ?? []).map((build, index) => ({
    rank: index + 1,
    priority: [...build.skills],
    order: [...(build.orders[0] ?? [])]
  }))

  if (buildDetails) {
    addItems('starting', buildDetails.starterItems)
    addItems('boots', buildDetails.boots)
    if (details.kind === 'arena') addItems('prism', details.prismItems)
    addItems('core', buildDetails.coreItems)
    addItems('last', buildDetails.lastItems)
  }

  const runes =
    details.kind !== 'aram_mayhem' && buildDetails && 'runes' in buildDetails
      ? buildDetails.runes.map((page, index) => ({
          rank: index + 1,
          primaryStyleId: page.primaryStyleId,
          secondaryStyleId: page.secondaryStyleId,
          primaryRuneIds: [...page.primaryRuneIds],
          secondaryRuneIds: [...page.secondaryRuneIds],
          statShardIds: [...page.statShardIds],
          perks: [...page.primaryRuneIds, ...page.secondaryRuneIds, ...page.statShardIds].map(
            (id) => resource(id, resources.perk(id))
          )
        }))
      : []

  const spellRecommendations =
    buildDetails && 'summonerSpells' in buildDetails ? buildDetails.summonerSpells : []
  const summonerSpells = spellRecommendations.map((spells, index) => ({
    rank: index + 1,
    spells: spells.spellIds.map((id) => resource(id, resources.spell(id)))
  }))

  const buildReference = details.kind === 'aram_mayhem' ? details.build?.reference : undefined

  return {
    ...resource(summary.championId, champion),
    rank: summary.rank !== null && summary.rank > 0 ? summary.rank : null,
    tier: summary.tier,
    position: 'none',
    searchKeywords: [...(champion.searchKeywords ?? [])],
    winRate: summary.winRate,
    pickRate: summary.pickRate,
    banRate: summary.banRate,
    ...(buildReference ? { buildReference: { ...buildReference } } : {}),
    runes,
    summonerSpells,
    items: itemGroups,
    augments: mobileAugmentsFromData(details, resources),
    abilities
  }
}

export function mobileChampionsFromData(
  overview: OpggChampionDataRow[] | null,
  resources: MobileResourceResolver,
  position: MobileChampion['position'] = 'all'
): MobileChampion[] {
  const champions = new Map<number, MobileChampion>()

  for (const item of overview ?? []) {
    const mobileChampion = mobileChampionFromOverview(item, resources)
    if (position !== 'all' && position !== 'none' && mobileChampion.position !== position) {
      continue
    }

    if (!champions.has(item.championId)) {
      champions.set(item.championId, mobileChampion)
    }
  }

  return [...champions.values()].toSorted(
    (first, second) => (first.rank ?? Infinity) - (second.rank ?? Infinity)
  )
}
