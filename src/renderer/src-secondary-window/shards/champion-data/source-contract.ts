import type { ChampionRunesConfig, SummonerSpellsConfig } from '@shared/shards/auto-champ-config'
import { CHAMPION_DATA_SOURCE_ORDER } from '@shared/types/champion-data'
import type { ComputedRef } from 'vue'

export const AUTOMATIC_LOADOUT_SOURCE_ORDER = [...CHAMPION_DATA_SOURCE_ORDER, 'aramhex'] as const

export type AutomaticLoadoutSourceId = (typeof AUTOMATIC_LOADOUT_SOURCE_ORDER)[number]

/** LCU values shared by every source. Null closes the managed page. */
export interface CurrentGameInput {
  readonly championId: number
  readonly assignedPosition: string
  readonly gameMode: string
  readonly queueType: string
  readonly queueId: number
}

type DataStatus =
  | 'idle'
  | 'loading'
  | 'empty'
  | 'load-error'
  | 'missing-position'
  | 'unsupported-mode'
  | 'source-unavailable'

export type Recommendation<T> =
  { status: DataStatus; error?: string } | { status: 'ready'; value: T }

export interface RecommendedLoadout {
  /** Identifies the source query so changing preferences invalidates a pending write. */
  queryKey: string
  runes: Recommendation<ChampionRunesConfig>
  summonerSpells: Recommendation<SummonerSpellsConfig>
  itemSet: Recommendation<RecommendedItemSet>
}

export type BindCurrentGameSource = (
  input: ComputedRef<CurrentGameInput | null>
) => () => RecommendedLoadout

export interface RecommendedItemSet {
  uid: string
  title: string
  groups: { title: string; itemIds: number[] }[]
}

export interface ChampionDataCommands {
  setRunes(config: ChampionRunesConfig, name: string): Promise<boolean>

  setSummonerSpells(config: SummonerSpellsConfig): Promise<SummonerSpellsConfig>

  setItemSet(plan: RecommendedItemSet): Promise<void>
}

export function loadoutStatus(status: DataStatus, error?: string): RecommendedLoadout {
  return {
    queryKey: '',
    runes: { status, error },
    summonerSpells: { status, error },
    itemSet: { status, error }
  }
}

export function recommended<T>(value: T | undefined): Recommendation<T> {
  return value ? { status: 'ready', value } : { status: 'empty' }
}

export function toSummonerSpellsConfig(ids: readonly number[]): SummonerSpellsConfig | undefined {
  if (ids.length !== 2 || ids[0] === ids[1] || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    return undefined
  }

  return { spell1Id: ids[0], spell2Id: ids[1] }
}
