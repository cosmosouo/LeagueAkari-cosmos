import type { AramhexAugmentStats } from '@shared/data-sources/aramhex'
import type { AramkitDetails } from '@shared/data-sources/aramkit'
import { describe, expect, it } from 'vitest'

import {
  type Qq101MayhemDetails,
  bestOffer,
  createMayhemAugmentRecommendations
} from './augment-recommendations'

function sample(augmentId: number, wins: number, games = 10000): AramhexAugmentStats {
  return { augmentId, wins, games, winRate: wins / games, lowSample: games < 3000, band: 'high' }
}

describe('Mayhem three-card recommendations', () => {
  it('displays the actual sample but prefers reliable cards after a reroll', () => {
    const rows = createMayhemAugmentRecommendations(
      17,
      [sample(3081, 5117), sample(1029, 6092), sample(1068, 5380), sample(3173, 1, 1)],
      null,
      [{ id: 3173, tier: 1, performance: 96, popular: 2 }]
    )

    expect(rows.find((row) => row.augmentId === 3173)).toMatchObject({
      winRate: 1,
      games: 1,
      lowSample: true,
      band: 'high',
      source: 'aramhex',
      ratingSource: 'opgg'
    })
    expect(bestOffer([3081, 1068, 3173], rows)).toBe(1068)
    expect(bestOffer([3081, 1029, 3173], rows)).toBe(1029)
  })

  it('compares small samples when all available cards have limited data', () => {
    const rows = createMayhemAugmentRecommendations(17, [sample(1, 9, 20), sample(2, 13, 20)], null)
    expect(bestOffer([1, null, 2], rows)).toBe(2)
  })

  it('skips ties and does not interpret an OP.GG grade as a win rate', () => {
    const rows = createMayhemAugmentRecommendations(17, [sample(1, 5460), sample(2, 5460)], null, [
      { id: 3, tier: 0, performance: 98, popular: 1 }
    ])

    expect(bestOffer([3, 1, 2], rows)).toBeNull()
    expect(bestOffer([1, null, 3], rows)).toBeNull()
    expect(rows.find((row) => row.augmentId === 3)).toMatchObject({
      winRate: null,
      games: null,
      rating: 'T0',
      source: 'opgg'
    })
  })

  it('uses QQ101 before OP.GG and fills remaining fields from AramHex and ARAMKit', () => {
    const qq101 = {
      championId: 17,
      date: '20261213',
      augments: [
        { augmentId: 1, championId: 17, grade: 'S', pickRate: 0.12 },
        { augmentId: 1, championId: 99, grade: 'D', pickRate: 0.01 }
      ]
    } as Qq101MayhemDetails
    const aramkit = {
      champion: { id: 17, stats: { winRate: 0.53 } },
      augments: {
        all: [
          { id: 1, tier: 'B', winRate: 0.58, sampleCount: 500, pickRate: 0.04 },
          { id: 2, tier: 'B', winRate: 0.57, sampleCount: 500, pickRate: 0.03 },
          { id: 3, tier: 'A', winRate: 0.54, sampleCount: 500, pickRate: 0.02 }
        ],
        stages: {}
      },
      augmentCombinations: []
    } as unknown as AramkitDetails

    const rows = createMayhemAugmentRecommendations(
      17,
      [
        {
          augmentId: 1,
          games: 5000,
          wins: 3000,
          winRate: 0.6,
          lowSample: false,
          band: 'high'
        }
      ],
      qq101,
      [
        { id: 1, tier: 0, performance: 99, popular: 99 },
        { id: 2, tier: 2, performance: 90, popular: 10 },
        { id: 4, tier: 1, performance: 80, popular: 8 }
      ],
      aramkit
    )

    expect(rows.find((row) => row.augmentId === 1)).toMatchObject({
      rating: 'S',
      ratingSource: 'qq101',
      pickRate: 0.12,
      winRate: 0.6,
      source: 'aramhex',
      band: 'high'
    })
    expect(rows.find((row) => row.augmentId === 2)).toMatchObject({
      rating: 'T2',
      ratingSource: 'opgg',
      pickRate: 0.03,
      winRate: 0.57,
      source: 'aramkit',
      band: null
    })
    expect(rows.find((row) => row.augmentId === 3)).toMatchObject({
      rating: 'A',
      ratingSource: 'aramkit',
      pickRate: 0.02,
      winRate: 0.54,
      source: 'aramkit'
    })
    expect(rows.find((row) => row.augmentId === 4)).toMatchObject({
      rating: 'T1',
      ratingSource: 'opgg',
      pickRate: null,
      winRate: null,
      source: 'opgg'
    })
  })
})
