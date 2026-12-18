import type { OpggChampionDataMode } from '@shared/types/opgg'

export type ChampionRankSource = 'qq101' | 'opgg' | 'aramhex'

export interface BenchChampionRank {
  rank: number
  grade?: string
  source: ChampionRankSource
  winRate?: number | null
}

export interface BenchChampionOption {
  championId: number
  availability: 'available' | 'waiting' | 'locked'
  rank?: number
  rankMode?: OpggChampionDataMode
  grade?: string
  rankSource?: ChampionRankSource
}
