import type { OpggChampionDataMode } from '@shared/types/opgg'

export interface BenchChampionOption {
  championId: number
  availability: 'available' | 'waiting' | 'locked'
  rank?: number
  rankMode?: OpggChampionDataMode
  grade?: string
  rankSource?: 'qq101' | 'aramhex'
}
