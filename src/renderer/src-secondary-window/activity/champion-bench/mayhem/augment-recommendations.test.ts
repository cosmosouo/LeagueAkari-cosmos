import type { AramhexAugmentStats } from '@shared/data-sources/aramhex'
import { describe, expect, it } from 'vitest'

import { bestOffer, createMayhemAugmentRecommendations } from './augment-recommendations'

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
})
