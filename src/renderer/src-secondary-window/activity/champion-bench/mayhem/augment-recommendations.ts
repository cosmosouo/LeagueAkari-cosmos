import type { AramhexAugmentStats } from '@shared/data-sources/aramhex'
import type { AramkitDetails } from '@shared/data-sources/aramkit'
import type { Qq101DataSource } from '@shared/data-sources/qq101'
import type { OpggAramMayhemChampionAugment } from '@shared/types/opgg'

export type Qq101MayhemDetails = Awaited<ReturnType<Qq101DataSource['getMayhemDetails']>>
export type MayhemRecommendationSource = 'qq101' | 'opgg' | 'aramhex' | 'aramkit'

export interface MayhemAugmentRecommendation {
  augmentId: number
  winRate: number | null
  games: number | null
  rating: string | null
  pickRate: number | null
  lowSample: boolean
  source: MayhemRecommendationSource
  ratingSource: Exclude<MayhemRecommendationSource, 'aramhex'> | null
  band: 'casual' | 'mid' | 'high' | null
}

export function createMayhemAugmentRecommendations(
  championId: number,
  aramhexRows: readonly AramhexAugmentStats[],
  qq101Details: Qq101MayhemDetails | null,
  opggRows: readonly OpggAramMayhemChampionAugment[] = [],
  aramkitDetails: AramkitDetails | null = null
) {
  const qq101Augments = new Map(
    (qq101Details?.augments ?? [])
      .filter((augment) => augment.championId === championId)
      .map((augment) => [augment.augmentId, augment])
  )
  const opggAugments = new Map(
    opggRows.filter((row) => row.tier !== null).map((row) => [row.id, row] as const)
  )
  const aramhexAugments = new Map(aramhexRows.map((row) => [row.augmentId, row] as const))
  const aramkitAugments = new Map(
    (aramkitDetails?.augments.all ?? []).map((row) => [row.id, row] as const)
  )
  const augmentIds = new Set([
    ...qq101Augments.keys(),
    ...opggAugments.keys(),
    ...aramhexAugments.keys(),
    ...aramkitAugments.keys()
  ])

  const recommendations = [...augmentIds].map<MayhemAugmentRecommendation>((augmentId) => {
    const qq101 = qq101Augments.get(augmentId)
    const opgg = opggAugments.get(augmentId)
    const aramhex = aramhexAugments.get(augmentId)
    const aramkit = aramkitAugments.get(augmentId)

    // Ratings and pick rates follow QQ101 -> OP.GG -> ARAMKit. AramHex and
    // ARAMKit supply champion win-rate samples that the two primary sources
    // do not expose, with ARAMKit only filling gaps left by AramHex.
    const opggRating = opgg?.tier != null ? `T${opgg.tier}` : null
    const rating = qq101?.grade || opggRating || aramkit?.tier || null
    const ratingSource = qq101?.grade
      ? ('qq101' as const)
      : opggRating
        ? ('opgg' as const)
        : aramkit?.tier
          ? ('aramkit' as const)
          : null
    const winRateSource = aramhex ? ('aramhex' as const) : aramkit ? ('aramkit' as const) : null

    return {
      augmentId,
      winRate: aramhex?.winRate ?? aramkit?.winRate ?? null,
      games: aramhex?.games ?? aramkit?.sampleCount ?? null,
      rating,
      ratingSource,
      pickRate: qq101?.pickRate ?? aramkit?.pickRate ?? null,
      lowSample: aramhex?.lowSample ?? (aramkit ? aramkit.sampleCount < 100 : false),
      source: winRateSource ?? (qq101 ? 'qq101' : opgg ? 'opgg' : aramkit ? 'aramkit' : 'aramhex'),
      band: aramhex?.band ?? null
    }
  })

  const fallbackOrder: Record<MayhemRecommendationSource, number> = {
    qq101: 0,
    opgg: 1,
    aramhex: 2,
    aramkit: 3
  }

  return recommendations.sort((a, b) => {
    if (a.winRate !== null && b.winRate !== null) {
      return b.winRate - a.winRate
    }

    if (a.winRate !== null) {
      return -1
    }

    if (b.winRate !== null) {
      return 1
    }

    return (
      fallbackOrder[a.ratingSource ?? a.source] - fallbackOrder[b.ratingSource ?? b.source] ||
      (b.pickRate ?? 0) - (a.pickRate ?? 0)
    )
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
