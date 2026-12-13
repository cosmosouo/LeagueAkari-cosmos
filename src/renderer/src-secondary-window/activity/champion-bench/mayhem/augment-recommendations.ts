import type { AramhexAugmentStats } from '@shared/data-sources/aramhex'
import type { Qq101DataSource } from '@shared/data-sources/qq101'
import type { OpggAramMayhemChampionAugment } from '@shared/types/opgg'

export type Qq101MayhemDetails = Awaited<ReturnType<Qq101DataSource['getMayhemDetails']>>

export interface MayhemAugmentRecommendation {
  augmentId: number
  winRate: number | null
  games: number | null
  rating: string | null
  pickRate: number | null
  lowSample: boolean
  source: 'aramhex' | 'qq101' | 'opgg'
  ratingSource: 'qq101' | 'opgg' | null
  band: 'casual' | 'mid' | 'high' | null
}

export function createMayhemAugmentRecommendations(
  championId: number,
  aramhexRows: readonly AramhexAugmentStats[],
  qq101Details: Qq101MayhemDetails | null,
  opggRows: readonly OpggAramMayhemChampionAugment[] = []
) {
  const recommendations = new Map<number, MayhemAugmentRecommendation>()
  const qq101Augments = new Map(
    (qq101Details?.augments ?? [])
      .filter((augment) => augment.championId === championId)
      .map((augment) => [augment.augmentId, augment])
  )

  for (const augment of aramhexRows) {
    const qq101 = qq101Augments.get(augment.augmentId)

    recommendations.set(augment.augmentId, {
      augmentId: augment.augmentId,
      winRate: augment.winRate,
      games: augment.games,
      rating: qq101?.grade ?? null,
      ratingSource: qq101?.grade ? 'qq101' : null,
      pickRate: qq101?.pickRate ?? null,
      lowSample: augment.lowSample,
      source: 'aramhex',
      band: augment.band
    })
  }

  for (const augment of qq101Augments.values()) {
    if (recommendations.has(augment.augmentId)) {
      continue
    }

    recommendations.set(augment.augmentId, {
      augmentId: augment.augmentId,
      winRate: null,
      games: null,
      rating: augment.grade,
      ratingSource: augment.grade ? 'qq101' : null,
      pickRate: augment.pickRate,
      lowSample: false,
      source: 'qq101',
      band: null
    })
  }

  for (const row of opggRows) {
    if (row.tier === null) continue
    const current = recommendations.get(row.id)
    if (current?.rating) continue

    recommendations.set(row.id, {
      augmentId: row.id,
      winRate: current?.winRate ?? null,
      games: current?.games ?? null,
      rating: `T${row.tier}`,
      ratingSource: 'opgg',
      pickRate: current?.pickRate ?? null,
      lowSample: current?.lowSample ?? false,
      source: current?.winRate != null ? current.source : 'opgg',
      band: current?.band ?? null
    })
  }

  return [...recommendations.values()].sort((a, b) => {
    if (a.winRate !== null && b.winRate !== null) {
      return b.winRate - a.winRate
    }

    if (a.winRate !== null) {
      return -1
    }

    if (b.winRate !== null) {
      return 1
    }

    return (b.pickRate ?? 0) - (a.pickRate ?? 0)
  })
}

export function bestOffer(
  offers: readonly (number | null)[],
  rows: readonly MayhemAugmentRecommendation[]
) {
  const candidates = rows.filter((row) => row.winRate !== null && offers.includes(row.augmentId))
  if (candidates.length < 2) return null

  // Rows are ordered by champion win rate. Prefer reliable samples in the current offer.
  const reliable = candidates.filter((row) => !row.lowSample)
  const [best, next] = reliable.length ? reliable : candidates
  return best.winRate === next?.winRate ? null : best.augmentId
}
