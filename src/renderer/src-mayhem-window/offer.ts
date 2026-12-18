import type { MayhemAugmentRecommendation } from '@secondary-window/activity/champion-bench/mayhem/augment-recommendations'
import type { AramhexBand } from '@shared/data-sources/aramhex'
import type { AramkitDetails } from '@shared/data-sources/aramkit'

export const DESTINY_ID = 3081
const PANDORA = 12317
const transformations = new Map([
  [1237, 'kGold'],
  [1238, 'kPrismatic'],
  [1243, 'any'],
  [PANDORA, 'kPrismatic']
])

function normalize(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
}

function oneCharacterOff(text: string, name: string) {
  if (Math.abs(text.length - name.length) > 1 || Math.min(text.length, name.length) < 4)
    return false
  let index = 0
  while (index < text.length && text[index] === name[index]) index++
  return (
    text.slice(index + Number(text.length >= name.length)) ===
    name.slice(index + Number(name.length >= text.length))
  )
}

export function matchOffer(
  titles: readonly string[],
  catalog: readonly { id: number; name: string }[]
) {
  const entries = catalog.map(({ id, name }) => ({ id, name: normalize(name) }))
  const texts = titles.map(normalize)
  const slots = texts.map((text) => {
    if (text.length < 2 || text.endsWith('碎片') || text.endsWith('shard')) return null
    const exact = entries.find((entry) => entry.name === text)
    if (exact) return exact.id
    const matches = new Set(
      entries.filter((entry) => oneCharacterOff(text, entry.name)).map((entry) => entry.id)
    )
    return matches.size === 1 ? [...matches][0] : null
  })

  const recognized = slots.filter((id) => id !== null)
  if (
    ![3, 4].includes(slots.length) ||
    recognized.length < 2 ||
    new Set(recognized).size !== recognized.length
  )
    return []
  if (recognized.length === slots.length) return slots

  // Windows OCR can clip the last character of a short Chinese title. Only
  // recover it after other cards have established the layout.
  const resolved = slots.map((id, index) => {
    const prefix = texts[index]
    if (id !== null || !/^\p{Script=Han}{2,3}$/u.test(prefix) || prefix.endsWith('碎片')) return id

    const candidates = entries.filter(({ name }) => name.startsWith(prefix))
    const match = candidates.find(({ name }) => name.length === prefix.length + 1)
    if (!match || candidates.some((entry) => entry.id !== match.id)) return null
    return match.id
  })

  // On collision keep only the original observation, regardless of card order.
  return resolved.map((id, index) =>
    resolved.indexOf(id) === resolved.lastIndexOf(id) ? id : slots[index]
  )
}

export interface Selection {
  ids: number[]
  rounds: number
  pending?: { rarity: string; count: number; excluded: number[] }
  replaced?: number[]
}

export function recordChoice(state: Selection, id: number): Selection {
  if (state.ids.includes(id)) return state
  const rounds = state.rounds + 1
  const rarity = transformations.get(id)
  const replaced = state.replaced?.filter((previous) => previous !== id)
  if (!rarity) return { ids: [...state.ids, id], rounds, replaced }
  // Chaos grants two augments in a single round. Pandora replaces the entire set.
  const ids = id === PANDORA ? [] : state.ids
  const count = id === PANDORA ? Math.max(rounds, state.ids.length + 1) : id === 1243 ? 2 : 1
  return {
    ids,
    rounds,
    replaced: id === PANDORA ? state.ids : replaced,
    pending: { rarity, count, excluded: state.ids }
  }
}

export function readOwned(
  state: Selection,
  observed: readonly number[],
  rarities: ReadonlyMap<number, string>
): Selection {
  const { pending } = state
  const found = [...new Set(observed)].filter(
    (id) =>
      rarities.has(id) &&
      !transformations.has(id) &&
      !state.replaced?.includes(id) &&
      !state.ids.includes(id)
  )
  if (!found.length) return state
  if (pending) {
    const additions = found
      .filter(
        (id) =>
          !pending.excluded.includes(id) &&
          (pending.rarity === 'any' || rarities.get(id) === pending.rarity)
      )
      .slice(0, pending.count)
    if (!additions.length) return state
    const remaining = pending.count - additions.length
    return {
      ...state,
      ids: [...state.ids, ...additions],
      pending: remaining > 0 ? { ...pending, count: remaining } : undefined
    }
  }
  // A partially occluded HUD must not remove a previously confirmed pick.
  return { ...state, ids: [...state.ids, ...found], rounds: state.rounds + found.length }
}

function synergy(id: number, owned: number[], details: AramkitDetails | null) {
  if (!details) return null
  const combo = details.augmentCombinations
    .filter(
      (pair) =>
        pair.sampleCount >= 100 &&
        pair.winRate >= Math.max(0.5, details.champion.stats.winRate + 0.02) &&
        pair.augmentIds.includes(id) &&
        pair.augmentIds.some((other) => other !== id && owned.includes(other))
    )
    .sort((a, b) => b.winRate - a.winRate)[0]
  return combo
    ? { partner: combo.augmentIds.find((other) => other !== id)!, winRate: combo.winRate }
    : null
}

export function scoreOffer(
  slots: readonly (number | null)[],
  rows: readonly MayhemAugmentRecommendation[],
  selection: Selection,
  baselines: ReadonlyMap<AramhexBand | null, number>,
  details: AramkitDetails | null,
  rarities: ReadonlyMap<number, string>
) {
  const round = selection.rounds + 1
  const cards = slots.map((id) => {
    if (!id) return null
    const row = rows.find((entry) => entry.augmentId === id)
    const stage = details?.augments.stages[round]?.find((entry) => entry.id === id)
    const all = details?.augments.all.find((entry) => entry.id === id)
    const fallback = stage ?? all
    const winRate = row?.winRate ?? fallback?.winRate ?? null
    const games = row?.games ?? fallback?.sampleCount ?? 0
    const band = row?.band ?? null
    const baseline =
      row?.source === 'aramhex' && row.winRate != null
        ? baselines.get(band)
        : details?.champion.stats.winRate
    const delta = winRate != null && baseline != null ? (winRate - baseline) * 100 : null
    const combo = synergy(id, selection.ids, details)
    // Shrink noisy estimates towards the champion baseline. Stage effects are
    // differences within ARAMKit's own all-player cohort, never raw band rates.
    const stageEffect =
      stage && all && row?.winRate != null
        ? ((stage.winRate - all.winRate) * 100 * stage.sampleCount) / (stage.sampleCount + 300)
        : 0
    const score = delta == null ? null : (delta * games) / (games + 300) + stageEffect
    const rarity = rarities.get(id)
    const peers =
      rarity && row?.winRate != null
        ? rows.filter(
            (other) =>
              other.band === band &&
              other.winRate != null &&
              rarities.get(other.augmentId) === rarity
          )
        : []
    // All-player fallback rows are only a subset when a bracket is available.
    const incompletePool = band === null && rows.some((entry) => entry.band !== null)
    const rank =
      !incompletePool && peers.length > 1 && winRate != null
        ? 1 + peers.filter((entry) => (entry.winRate ?? 0) > winRate).length
        : null
    return {
      id,
      round,
      band,
      combo,
      games,
      winRate,
      delta,
      score,
      stageEffect,
      rarity,
      rank,
      total: peers.length,
      rating: row?.rating ?? fallback?.tier,
      pickRate: row?.pickRate ?? fallback?.pickRate,
      lowSample: Boolean(row?.lowSample || (games > 0 && games < 100)),
      source: row?.winRate != null ? row.source : fallback ? 'aramkit' : row?.source,
      verdict: ''
    }
  })
  const measured = cards.filter((card) => card != null).filter((card) => card.winRate != null)
  for (const card of measured) {
    const maximum = Math.max(
      ...measured.map((other) =>
        other.band === card.band && other.source === card.source ? other.games : 0
      )
    )
    if (maximum >= 1000 && card.games < maximum / 10) card.lowSample = true
  }
  const reliable = measured.filter((card) => !card.lowSample)
  // A missing baseline is not comparable with a relative score. Fall back to
  // the actual win rates only if all options have the same sample basis.
  if (!reliable.length || measured.length < 2) return cards
  const relative = reliable.every((card) => card.score != null)
  if (
    !relative &&
    reliable.some((card) => card.band !== reliable[0].band || card.source !== reliable[0].source)
  )
    return cards
  const ranked = reliable
    .map((card) => ({
      card,
      value: relative ? card.score! : card.winRate! * 100 + card.stageEffect
    }))
    .sort((a, b) => b.value - a.value)
  const [first, next] = ranked
  for (const { card, value } of ranked) {
    if (card === first.card && first.value !== next?.value) card.verdict = 'best'
    else if (value <= first.value - 2 || (relative && value < -0.5 && value !== first.value))
      card.verdict = 'reroll'
  }
  return cards
}
