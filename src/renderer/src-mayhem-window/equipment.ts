import type { AramhexDestinyItems } from '@shared/data-sources/aramhex'

import { DESTINY_ID } from './offer'

export interface ShopRow {
  itemIds: number[]
  winRate: number
  pickRate?: number
}

// Match upgrades, on-hit effects, damage over time and stat conversions to
// items the champion actually builds. These rates are champion-item samples.
const itemEffects: Record<number, number[]> = {
  1318: [3157],
  1319: [3068, 6664],
  1320: [6676],
  1336: [3031],
  1379: [4011],
  1996: [3078, 3100, 3508, 6662],
  2140: [3074],
  2143: [6610],
  2157: [6333],
  3150: [4646],
  1029: [3115, 3153, 3091, 3124, 6672, 3748, 3100],
  1092: [6653, 2503, 3118, 3068, 6664, 3153, 3074],
  3059: [6655, 3118, 3003, 3040, 3119, 3121, 3110, 3042, 3004, 6657, 2503],
  1048: [3031, 6676, 3094, 6673, 3085, 3508],
  1030: [3089, 4645, 3157, 6653, 2503, 3118],
  1097: [3089, 4645, 3157, 6653, 2503, 3118],
  1152: [3084],
  1058: [3115, 3085, 3124, 3153, 3091],
  1041: [3084, 3083, 3748, 2501, 3065, 6665],
  1181: [3084, 3083, 3748, 2501, 3065],
  2018: [3115, 3091, 3124, 3085],
  1390: [3089, 3100, 3115, 4645],
  3055: [3118, 6696],
  3118: [3118, 6696],
  1388: [3118, 6653, 2503, 3161],
  1079: [3124, 3153, 3115, 3085, 3091],
  1081: [3124, 3153, 3115, 3085, 3091]
}

export function matchingItems(
  owned: readonly number[],
  rows: ShopRow[],
  destiny: AramhexDestinyItems | null
) {
  const matches = new Map<number, { itemId: number; augmentId: number; winRate: number }>()
  if (owned.includes(DESTINY_ID)) {
    for (const item of destiny?.items ?? [])
      matches.set(item.itemId, { ...item, augmentId: DESTINY_ID })
  }
  for (const augmentId of owned) {
    const relevant = itemEffects[augmentId]
    if (!relevant) continue
    for (const row of rows) {
      const [itemId] = row.itemIds
      if (row.itemIds.length === 1 && relevant.includes(itemId) && !matches.has(itemId)) {
        matches.set(itemId, { itemId, augmentId, winRate: row.winRate })
      }
    }
  }
  return [...matches.values()].sort((a, b) => b.winRate - a.winRate).slice(0, 3)
}
