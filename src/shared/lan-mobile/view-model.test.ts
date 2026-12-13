import type { OpggChampionDataDetails, OpggChampionDataRow } from '@shared/types/champion-data/opgg'
import { describe, expect, it } from 'vitest'

import { isAllowedMobileAssetPath, mobileAssetFromPath } from './protocol'
import {
  type MobileResourceResolver,
  mobileAugmentsFromData,
  mobileChampionsFromData
} from './view-model'

const resources: MobileResourceResolver = {
  champion: (id) => ({
    name: `Champion ${id}`,
    iconPath: `/lol-game-data/assets/v1/champion-icons/${id}.png`
  }),
  augment: (id) => ({
    name: id === 2 ? '升级：无尽之刃' : '暴击飞弹',
    iconPath: `/lol-game-data/assets/augments/${id}.png`,
    rarity: 'kGold'
  }),
  item: () => null,
  perk: () => null,
  spell: () => null
}

function championRow(
  championId: number,
  rank: number | null,
  position?: OpggChampionDataRow['position'],
  tier: number | null = null
): OpggChampionDataRow {
  return {
    championId,
    position,
    rank,
    tier,
    winRate: null,
    pickRate: null,
    banRate: null,
    play: null,
    win: null,
    loss: null,
    counters: []
  }
}

describe('phone champion data', () => {
  it('preserves leaderboard ranks and names without inventing a rank for missing data', () => {
    const champions = mobileChampionsFromData([championRow(99, 7), championRow(1, null)], resources)
    expect(champions.map((champion) => [champion.id, champion.rank, champion.name])).toEqual([
      [99, 7, 'Champion 99'],
      [1, null, 'Champion 1']
    ])
  })

  it('sorts Mayhem recommendations by strength and retains complete augment names', () => {
    const details = {
      kind: 'aram_mayhem',
      summary: { championId: 1 },
      hasContent: true,
      kiwiAugmentGroups: [
        {
          rarity: 'all',
          augments: [
            {
              augmentId: 2,
              tier: 2,
              performance: 0,
              popular: 0,
              rarity: 'kGold',
              sortRanks: { default: 1, performance: 0, popular: 0 }
            },
            {
              augmentId: 1,
              tier: 0,
              performance: 0,
              popular: 0,
              rarity: 'kGold',
              sortRanks: { default: 0, performance: 1, popular: 1 }
            }
          ]
        }
      ]
    } as unknown as OpggChampionDataDetails

    const cards = mobileAugmentsFromData(details, resources)
    expect(cards.map((card) => [card.rank, card.name])).toEqual([
      [1, '暴击飞弹'],
      [2, '升级：无尽之刃']
    ])
    expect(cards[0]).toEqual({
      id: 1,
      name: '暴击飞弹',
      icon: { source: 'lcu', path: '/lol-game-data/assets/augments/1.png' },
      rank: 1,
      rarity: 'kGold'
    })
  })

  it('shows the selected position and uses that position’s champion rank', () => {
    const overview = [
      championRow(99, 7, 'mid', 2),
      championRow(99, 3, 'support', 1),
      championRow(1, 1, 'top', 1)
    ]

    expect(mobileChampionsFromData(overview, resources, 'utility')).toMatchObject([
      { id: 99, position: 'utility', rank: 3 }
    ])
    expect(mobileChampionsFromData(overview, resources, 'middle')).toMatchObject([
      { id: 99, position: 'middle', rank: 7 }
    ])
    expect(mobileChampionsFromData(overview, resources, 'all')).toHaveLength(2)
  })

  it('allows client images while refusing non-image endpoints and traversal', () => {
    expect(
      mobileAssetFromPath('akari://league-client/lol-game-data/assets/perks/rune.png')
    ).toEqual({ source: 'lcu', path: '/lol-game-data/assets/perks/rune.png' })
    expect(isAllowedMobileAssetPath('/lol-game-data/assets/%2e%2e/private.png')).toBe(false)
    expect(isAllowedMobileAssetPath('/lol-game-data/assets/../private.png')).toBe(false)
    expect(isAllowedMobileAssetPath('/lol-perks/v1/pages')).toBe(false)
    expect(mobileAssetFromPath('https://user:password@example.com/icon.png')).toBeNull()
    expect(mobileAssetFromPath('https://invalid host/icon.png')).toBeNull()
  })
})
