import { createMayhemAugmentRecommendations } from '@secondary-window/activity/champion-bench/mayhem/augment-recommendations'
import type { AramkitDetails } from '@shared/data-sources/aramkit'
import { describe, expect, it } from 'vitest'

import { matchingItems } from './equipment'
import { type Selection, matchOffer, readOwned, recordChoice, scoreOffer } from './offer'

const catalog = [
  { id: 3081, name: '命运之武器' },
  { id: 1068, name: '循环往复' },
  { id: 1084, name: '穿针引线' },
  { id: 1029, name: '虚幻武器' }
]
const names = catalog.map((entry) => entry.name)
const rarities = new Map([
  ...catalog.map(({ id }) => [id, 'kGold'] as const),
  [1388, 'kPrismatic'],
  [3060, 'kPrismatic']
])
const initial: Selection = { ids: [], rounds: 0 }
const baseline = new Map([[null, 0.53]])

function stats(id: number, winRate: number, games = 10000) {
  return {
    augmentId: id,
    games,
    wins: Math.round(games * winRate),
    winRate,
    lowSample: false,
    band: null
  }
}

function stage(id: number, winRate: number) {
  return { id, winRate, sampleCount: 10000, tier: 'A', pickRate: 0.06 }
}

const details: AramkitDetails = {
  champion: { id: 17, stats: { winRate: 0.53 } },
  augments: { all: [stage(1029, 0.57)], stages: { 2: [stage(1029, 0.62)] } },
  augmentCombinations: [
    { augmentIds: [1029, 1388], winRate: 0.65, sampleCount: 17804 },
    { augmentIds: [1388, 1068], winRate: 0.8, sampleCount: 10 },
    { augmentIds: [1084, 1388], winRate: 0.54, sampleCount: 2000 }
  ]
}

describe('Mayhem offer recognition', () => {
  it('keeps the fourth column in place after a partial scan, typo or reroll', () => {
    expect(matchOffer(names.slice(0, 3), catalog)).toEqual([3081, 1068, 1084])
    expect(matchOffer([names[0], '', '', '虚却武器'], catalog)).toEqual([3081, null, null, 1029])
    expect(matchOffer(names.toReversed(), catalog)).toEqual([1029, 1084, 1068, 3081])
    expect(matchOffer([names[0], names[0], names[1]], catalog)).toEqual([])
    expect(matchOffer([names[0], '', '属性碎片', ''], catalog)).toEqual([])
    expect(matchOffer(names.slice(0, 2), catalog)).toEqual([])
  })

  it('recovers a clipped Chinese title only in a confirmed offer with a unique prefix', () => {
    const scan = ['命运之武器', '秘术冲拳', '双刀', '虚幻武器']
    const entries = [...catalog, { id: 1058, name: '秘术冲拳' }, { id: 1225, name: '双刀流' }]
    expect(matchOffer(scan, entries)).toEqual([3081, 1058, 1225, 1029])
    expect(matchOffer(scan, [...entries, { id: 2000, name: '双刀大师' }])[2]).toBeNull()
    expect(matchOffer(scan, [...entries, { id: 2001, name: '双刀' }])[2]).toBe(2001)
    expect(matchOffer(['双刀', '', '虚幻武器'], entries)).toEqual([])
    expect(matchOffer(['双刀', '双刀流', '虚幻武器'], entries)).toEqual([null, 1225, 1029])
  })

  it('keeps confirmed cards when two clipped titles would resolve to the same augment', () => {
    const entries = [...catalog, { id: 1225, name: '双刀流' }]
    const scan = ['双刀', '双刀', '命运之武器', '虚幻武器']
    expect(matchOffer(scan, entries)).toEqual([null, null, 3081, 1029])
  })

  it('scores the fourth card, filters noise and ranks within rarity', () => {
    const rows = createMayhemAugmentRecommendations(
      17,
      [
        stats(3081, 0.5),
        stats(1068, 0.59),
        stats(1084, 0.9, 200),
        stats(1029, 0.6),
        stats(1388, 0.8)
      ],
      null
    )
    const cards = scoreOffer(matchOffer(names, catalog), rows, initial, baseline, null, rarities)
    expect(cards.map((card) => card?.verdict)).toEqual(['reroll', '', '', 'best'])
    expect(cards[2]?.lowSample).toBe(true)
    expect(cards[3]).toMatchObject({ rank: 2, total: 4, round: 1 })
    expect(cards[3]?.delta).toBeCloseTo(7)
  })

  it('uses stage effects for the corresponding round and real pair samples for the selected partner', () => {
    const rows = createMayhemAugmentRecommendations(
      17,
      [stats(1068, 0.59), stats(1029, 0.57)],
      null
    )
    const slots = [1029, 1068, 1084]
    const first = scoreOffer(slots, rows, initial, baseline, details, rarities)
    expect(first[0]?.combo).toBeNull()
    expect(first[1]?.verdict).toBe('best')
    const second = scoreOffer(slots, rows, recordChoice(initial, 1388), baseline, details, rarities)
    expect(second[0]).toMatchObject({
      round: 2,
      verdict: 'best',
      winRate: 0.57,
      combo: { partner: 1388, winRate: 0.65 }
    })
    expect(second[1]?.combo).toBeNull()
    expect(second[2]?.combo).toBeNull()
    expect(second[2]?.winRate).toBeNull()
  })

  it('withholds a winner for ties, inadequate samples and mixed brackets without baselines', () => {
    for (const samples of [
      [stats(1068, 0.55), stats(1029, 0.55)],
      [stats(1068, 0.55, 10), stats(1029, 0.59, 20)],
      [stats(1068, 0.55), { ...stats(1029, 0.59), band: 'high' as const }]
    ]) {
      const rows = createMayhemAugmentRecommendations(17, samples, null)
      const cards = scoreOffer([null, 1068, 1029], rows, initial, baseline, null, rarities)
      expect(cards.some((card) => card?.verdict)).toBe(false)
    }
  })

  it('compares ARAMKit win rates with the ARAMKit champion baseline', () => {
    const rows = [
      {
        augmentId: 1029,
        winRate: 0.57,
        games: 10000,
        rating: null,
        pickRate: null,
        lowSample: false,
        source: 'aramkit' as const,
        ratingSource: null,
        band: null
      },
      {
        augmentId: 1068,
        winRate: 0.55,
        games: 10000,
        rating: null,
        pickRate: null,
        lowSample: false,
        source: 'aramkit' as const,
        ratingSource: null,
        band: null
      }
    ]
    const cards = scoreOffer(
      [null, 1029, 1068],
      rows,
      initial,
      new Map([[null, 0.4]]),
      details,
      rarities
    )

    expect(cards[1]).toMatchObject({ source: 'aramkit', winRate: 0.57 })
    expect(cards[1]?.delta).toBeCloseTo(4)
    expect(cards[1]?.verdict).toBe('best')
  })
})

describe('Mayhem owned augments', () => {
  it('merges repeat clicks and partially occluded HUD observations without advancing a round twice', () => {
    const first = recordChoice(initial, 3081)
    expect(recordChoice(first, 3081)).toBe(first)
    expect(readOwned(first, [3081, 3081, 1237, 99999], rarities)).toBe(first)
    expect(readOwned(first, [1029], rarities)).toMatchObject({ ids: [3081, 1029], rounds: 2 })
  })

  it('tracks one or two transmuted results as a single round', () => {
    const gold = recordChoice(initial, 1237)
    expect(readOwned(gold, [1388], rarities)).toBe(gold)
    expect(readOwned(gold, [1029], rarities)).toMatchObject({ ids: [1029], rounds: 1 })
    const prism = readOwned(recordChoice(initial, 1238), [1388], rarities)
    const partial = readOwned(recordChoice(prism, 1243), [1388, 1029], rarities)
    expect(partial.pending?.count).toBe(1)
    const chaos = readOwned(partial, [1029, 1084], rarities)
    expect(chaos).toMatchObject({ ids: [1388, 1029, 1084], rounds: 2 })
    expect(chaos.pending).toBeUndefined()
  })

  it('discards stale picks and item matches when Pandora transforms the whole set', () => {
    const items = [
      { itemIds: [3115], winRate: 0.55 },
      { itemIds: [3153], winRate: 0.56 }
    ]
    const first = recordChoice(initial, 1029)
    expect(matchingItems(first.ids, items, null).map((item) => item.itemId)).toEqual([3153, 3115])
    const pending = recordChoice(first, 12317)
    expect(matchingItems(pending.ids, items, null)).toEqual([])
    const result = readOwned(pending, [1029, 1388, 3060], rarities)
    expect(result).toMatchObject({ ids: [1388, 3060], rounds: 2 })
    expect(readOwned(result, [1029], rarities)).toBe(result)
  })
})
