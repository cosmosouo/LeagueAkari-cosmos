import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import { useInstance } from '@renderer-shared/shards'
import { LanMobileRenderer } from '@renderer-shared/shards/lan-mobile'
import { useLanMobileStore } from '@renderer-shared/shards/lan-mobile/store'
import { LoggerRenderer } from '@renderer-shared/shards/logger'
import type { Qq101DetailView } from '@secondary-window/shards/champion-data/qq101/types'
import { toQq101Position } from '@shared/data-adapter/qq101/protocol'
import {
  type ChampionDataPosition,
  type LanMobileCommandResult,
  type LanMobileNavigationCommand,
  type LanMobileView,
  type MobileAugment,
  type MobileChampion,
  type MobileChampionDetails,
  type MobileItemGroup,
  type MobileResource
} from '@shared/lan-mobile'
import { mobileAssetFromPath } from '@shared/lan-mobile/protocol'
import {
  type MobileResourceResolver as OpggMobileResourceResolver,
  mobileAugmentsFromData,
  mobileChampionDetailsFromData,
  mobileChampionsFromData
} from '@shared/lan-mobile/view-model'
import {
  CHAMPION_DATA_SOURCE_ORDER,
  type ChampionDataSourceId,
  type Qq101ChampionDataMode,
  type Qq101ChampionDataPosition
} from '@shared/types/champion-data'
import {
  OPGG_CHAMPION_DATA_MODES,
  OPGG_RANKED_POSITIONS,
  type OpggChampionDataMode,
  type OpggRankedPosition,
  type OpggRegion,
  type OpggTierFilter
} from '@shared/types/opgg'
import { watchDebounced } from '@vueuse/core'
import { useTranslation } from 'i18next-vue'
import { type ComputedRef, computed } from 'vue'

import type { ChampionDataContext } from './context'
import { useRegionOptions, useTierOptions } from './opgg/utils/options'
import { useTierOptions as useQq101TierOptions } from './qq101/filters/tiers'
import { useChampionDataStore } from './shards/champion-data/store'

const MOBILE_TO_OPGG_POSITION: Record<ChampionDataPosition, OpggRankedPosition | 'all'> = {
  all: 'all',
  none: 'all',
  top: 'top',
  jungle: 'jungle',
  middle: 'mid',
  bottom: 'adc',
  utility: 'support'
}

const MOBILE_TO_QQ101_POSITION: Record<ChampionDataPosition, Qq101ChampionDataPosition> = {
  all: 'all',
  none: 'all',
  top: 'top',
  jungle: 'jungle',
  middle: 'middle',
  bottom: 'bottom',
  utility: 'utility'
}

const MOBILE_POSITION_BY_QQ101: Record<string, ChampionDataPosition> = {
  ALL: 'all',
  TOP: 'top',
  JUNGLE: 'jungle',
  MIDDLE: 'middle',
  BOTTOM: 'bottom',
  SUPPORT: 'utility',
  support: 'utility'
}

const MOBILE_POSITION_BY_OPGG: Record<string, ChampionDataPosition> = {
  all: 'all',
  top: 'top',
  jungle: 'jungle',
  mid: 'middle',
  adc: 'bottom',
  support: 'utility'
}

function plainDescription(html: string | undefined) {
  if (!html) return undefined
  const element = document.createElement('div')
  element.innerHTML = html.replace(/<br\s*\/?\s*>/gi, '\n')
  return element.textContent?.trim() || undefined
}

function mobileResource(
  id: number,
  value: { name: string; iconPath?: string; description?: string } | null
): MobileResource {
  const iconPath = value?.iconPath
  const icon = iconPath ? mobileAssetFromPath(iconPath) : null

  return {
    id,
    name: value?.name ?? String(id),
    icon,
    ...(value?.description ? { description: value.description } : {})
  }
}

function mobilePosition(value: string | undefined): ChampionDataPosition {
  if (!value) return 'none'
  return MOBILE_POSITION_BY_OPGG[value] ?? MOBILE_POSITION_BY_QQ101[value] ?? 'none'
}

interface Qq101MobileChampionRow {
  championId: number
  rank: number
  strengthTier?: string
  position?: string
  winRate?: number | null
  pickRate?: number | null
  banRate?: number | null
}

function qq101OverviewRows(overview: ChampionDataContext['qq101']['state']['overview']) {
  if (!overview) return [] as Qq101MobileChampionRow[]

  if (overview.mode === 'aram_mayhem') {
    return overview.board === 'champions'
      ? (overview.data.champions as Qq101MobileChampionRow[])
      : []
  }

  return overview.data.champions as Qq101MobileChampionRow[]
}

function qq101Champions(
  overview: ChampionDataContext['qq101']['state']['overview'],
  resources: OpggMobileResourceResolver,
  position: ChampionDataPosition
): MobileChampion[] {
  const champions = new Map<number, MobileChampion>()

  for (const item of qq101OverviewRows(overview)) {
    const itemPosition = mobilePosition(item.position)
    if (position !== 'all' && position !== 'none' && itemPosition !== position) continue
    if (champions.has(item.championId)) continue

    const value = resources.champion(item.championId)
    champions.set(item.championId, {
      ...mobileResource(item.championId, value),
      rank: item.rank > 0 ? item.rank : null,
      tier: item.strengthTier ?? null,
      position: itemPosition,
      searchKeywords: [...(value.searchKeywords ?? [])]
    })
  }

  return [...champions.values()].toSorted(
    (first, second) => (first.rank ?? Infinity) - (second.rank ?? Infinity)
  )
}

function qq101ItemGroup(
  slot: MobileItemGroup['slot'],
  items: { itemIds: number[]; rank?: number }[],
  resources: OpggMobileResourceResolver
): MobileItemGroup | null {
  if (!items.length) return null

  return {
    slot,
    options: items.map((item, index) => ({
      rank: item.rank ?? index + 1,
      items: item.itemIds.map((id) => mobileResource(id, resources.item(id)))
    }))
  }
}

function qq101Augments(
  detailView: Qq101DetailView | null,
  overview: ChampionDataContext['qq101']['state']['overview'],
  resources: OpggMobileResourceResolver
): MobileAugment[] {
  if (detailView?.mode === 'aram_mayhem' && detailView.recommendations.status === 'ready') {
    const rows = detailView.recommendations.data.augments
    const rarity = new Map(
      rows.filter((row) => row.quality).map((row) => [row.augmentId, row.quality])
    )
    const overall = rows.filter((row) => !row.quality)
    return (overall.length ? overall : rows).map((augment) => {
      const value = resources.augment(augment.augmentId)
      return {
        ...mobileResource(augment.augmentId, value),
        rank: augment.rank,
        rarity: rarity.get(augment.augmentId) ?? value.rarity ?? null
      }
    })
  }

  if (overview?.mode === 'aram_mayhem' && overview.board === 'augments') {
    return overview.data.augments.map((augment) => {
      const value = resources.augment(augment.augmentId)
      return {
        ...mobileResource(augment.augmentId, value),
        rank: augment.pickRank,
        rarity: augment.augmentTier === null ? null : (value.rarity ?? null)
      }
    })
  }

  return []
}

function qq101ChampionDetails(
  championId: number,
  detailView: Qq101DetailView | null,
  overview: ChampionDataContext['qq101']['state']['overview'],
  resources: OpggMobileResourceResolver
): MobileChampionDetails | null {
  if (!detailView || detailView.championId !== championId) return null

  const summary =
    detailView.mode === 'aram_mayhem' && detailView.summary.status === 'ready'
      ? detailView.summary.data.champions
      : qq101OverviewRows(overview?.mode === detailView.mode ? overview : null)
  const row: Qq101MobileChampionRow | undefined = summary.find(
    (champion) => champion.championId === championId
  )
  const value = resources.champion(championId)
  const itemGroups: MobileItemGroup[] = []
  let runes: MobileChampionDetails['runes'] = []
  let summonerSpells: MobileChampionDetails['summonerSpells'] = []
  let abilities: MobileChampionDetails['abilities'] = []

  if (detailView.mode === 'ranked') {
    const runeData = detailView.sections.runes
    if (runeData.status === 'ready') {
      runes = runeData.data.pages.map((page, index) => {
        const perkIds = [...page.primaryRuneIds, ...page.secondaryRuneIds, ...page.statShardIds]
        return {
          rank: page.rank || index + 1,
          primaryStyleId: page.primaryStyleId ?? null,
          secondaryStyleId: page.secondaryStyleId ?? null,
          primaryRuneIds: [...page.primaryRuneIds],
          secondaryRuneIds: [...page.secondaryRuneIds],
          statShardIds: [...page.statShardIds],
          perks: perkIds.map((id) => mobileResource(id, resources.perk(id)))
        }
      })
    }

    const spellData = detailView.sections.summonerSpells
    if (spellData.status === 'ready') {
      summonerSpells = spellData.data.recommendations.map((spell, index) => ({
        rank: spell.rank || index + 1,
        spells: spell.summonerSpellIds.map((id) => mobileResource(id, resources.spell(id)))
      }))
    }

    const skillData = detailView.sections.skillOrder
    if (skillData.status === 'ready') {
      abilities = skillData.data.options.map((skill, index) => ({
        rank: index + 1,
        priority: [...skill.abilityPriority],
        order: [...skill.levelOrder]
      }))
    }

    const buildData = detailView.sections.build
    if (buildData.status === 'ready') {
      for (const slot of ['starting', 'boots', 'core', 'fourth', 'fifth', 'sixth'] as const) {
        const group = qq101ItemGroup(slot, buildData.data.slots[slot], resources)
        if (group) itemGroups.push(group)
      }
    }
  } else if (detailView.recommendations.status === 'ready') {
    const data = detailView.recommendations.data
    const starting = qq101ItemGroup('starting', data.starting, resources)
    const boots = qq101ItemGroup('boots', data.boots, resources)
    const core = qq101ItemGroup('core', data.core, resources)
    const last = qq101ItemGroup('last', data.items, resources)
    for (const group of [starting, boots, core, last]) {
      if (group) itemGroups.push(group)
    }

    abilities = data.skillOrders.flatMap((skill) =>
      skill.plans.map((plan) => ({
        rank: plan.rank,
        priority: skill.abilityCodes.map(
          (code) => ({ 1: 'Q', 2: 'W', 3: 'E', 4: 'R' })[code] ?? ''
        ),
        order: plan.abilityCodes.map((code) => ({ 1: 'Q', 2: 'W', 3: 'E', 4: 'R' })[code] ?? '')
      }))
    )
  }

  return {
    ...mobileResource(championId, value),
    rank: row?.rank && row.rank > 0 ? row.rank : null,
    tier: row?.strengthTier ?? null,
    position: mobilePosition(
      detailView.mode === 'ranked' ? (detailView.position ?? undefined) : undefined
    ),
    searchKeywords: [...(value.searchKeywords ?? [])],
    winRate: row?.winRate ?? null,
    pickRate: row?.pickRate ?? null,
    banRate: row?.banRate ?? null,
    runes,
    summonerSpells,
    items: itemGroups,
    augments: qq101Augments(detailView, null, resources),
    abilities
  }
}

function qq101Modes() {
  return ['ranked', 'classic', 'aram', 'aram_mayhem'] as const
}

function qq101PositionOptions(t: (key: string) => string) {
  return ['all', 'top', 'jungle', 'middle', 'bottom', 'utility'].map((value) => ({
    label: t(`opgg.filters.positions.${MOBILE_TO_OPGG_POSITION[value as ChampionDataPosition]}`),
    value
  }))
}

export function useLanMobileBridge(
  context: ChampionDataContext,
  activeSource: ComputedRef<ChampionDataSourceId | null>,
  selectSource: (source: ChampionDataSourceId) => void
) {
  const store = useLanMobileStore()
  const championDataStore = useChampionDataStore()
  const resources = useAkariResourceProvider()
  const logger = useInstance(LoggerRenderer)
  const lanMobile = useInstance(LanMobileRenderer)
  const { t } = useTranslation()
  const { regionOptions } = useRegionOptions()
  const { tierOptions } = useTierOptions()
  const { tierOptions: qq101Tiers } = useQq101TierOptions()

  const resolver: OpggMobileResourceResolver = {
    champion: (id) => ({
      name: resources.champions.name(id),
      iconPath: resources.champions.icon(id)?.iconPath,
      searchKeywords: resources.champions.searchKeywords(id)
    }),
    item: (id) => {
      const value = resources.items.display(id)
      return value ? { ...value, description: plainDescription(value.descriptionHtml) } : null
    },
    perk: (id) => {
      const value = resources.perks.display(id)
      return value ? { ...value, description: plainDescription(value.longDescriptionHtml) } : null
    },
    spell: (id) => {
      const value = resources.summonerSpells.display(id)
      return value ? { ...value, description: plainDescription(value.description) } : null
    },
    augment: (id) => {
      const value = resources.augments.display(id)
      return {
        name: resources.augments.name(id),
        iconPath: value?.iconPath,
        rarity: value?.rarity,
        description: plainDescription(value?.tooltipHtml)
      }
    }
  }

  const source = computed(() => activeSource.value ?? championDataStore.effectiveDefaultSource)
  const view = computed<LanMobileView>(() => {
    const selectedSource = source.value ?? CHAMPION_DATA_SOURCE_ORDER[0]
    const sourceCanRequest = championDataStore.sourceStates[selectedSource].canRequest
    const common = {
      locale: resources.runtime.locale,
      source: selectedSource,
      effectiveSource: sourceCanRequest ? selectedSource : null,
      flashPosition: championDataStore.settings.flashPosition,
      filters: {
        sources: championDataStore.visibleSources.map((sourceId) => ({
          label: t(`opgg.filters.sources.${sourceId}`),
          value: sourceId,
          disabled: !championDataStore.sourceStates[sourceId].canRequest
        })),
        modes: [],
        positions: [],
        regions: [],
        tiers: [],
        patches: []
      }
    }

    if (selectedSource === 'qq101') {
      const qq = context.qq101.state
      const preferences = qq.requestedPreferences ?? championDataStore.settings.qq101Preferences
      const activePage = qq.pages.items.find((page) => page.id === qq.pages.activeId)
      const page = activePage ?? context.qq101.controller.pages.currentGamePage
      const detailView = page?.view ?? null
      const mode =
        activePage?.query?.mode ?? activePage?.currentGame?.requestedQuery.mode ?? preferences.mode
      const ranked = activePage && detailView?.mode === 'ranked' ? detailView : null
      const position = ranked?.position ? mobilePosition(ranked.position) : preferences.position
      const modes = qq101Modes()
      const patch = mode === 'ranked' ? (ranked?.patch ?? preferences.patch) : null
      const loading = activePage
        ? activePage.modeChange.status === 'loading' ||
          (detailView?.mode === 'aram_mayhem' && detailView.recommendations.status === 'loading')
        : qq.isLoading
      const championId = page?.championId ?? null
      const championDetails = championId
        ? qq101ChampionDetails(championId, detailView, qq.overview, resolver)
        : null

      return {
        ...common,
        mode,
        position,
        region: 'global',
        tier: String(ranked?.tier ?? preferences.tier),
        patch,
        tab: activePage ? 'champion' : 'champions',
        championId,
        loading,
        unavailable:
          !sourceCanRequest ||
          (!loading && (activePage ? !detailView : !qq.overview || Boolean(qq.error))),
        filters: {
          ...common.filters,
          modes: modes.map((mode) => ({ label: t(`opgg.filters.modes.${mode}`), value: mode })),
          positions: ['ranked', 'classic'].includes(mode)
            ? qq101PositionOptions((key) => t(key))
            : [],
          tiers:
            mode === 'ranked'
              ? qq101Tiers.value.map((tier) => ({
                  label: tier.label,
                  value: String(tier.value)
                }))
              : [],
          patches: mode === 'ranked' ? qq.patches.map((value) => ({ label: value, value })) : []
        },
        champions: qq101Champions(qq.overview, resolver, position),
        champion: championDetails,
        augments: activePage
          ? (championDetails?.augments ?? [])
          : qq101Augments(null, qq.overview, resolver)
      }
    }

    const snapshot = context.opgg.state.snapshot
    const query = snapshot.query
    const hasPosition = query.mode === 'ranked' || query.mode === 'flex'
    const supportsRegion = query.mode !== 'aram_mayhem'
    const supportsTier = query.mode !== 'aram_mayhem' && query.mode !== 'arena'
    const supportsPatch = query.mode !== 'aram_mayhem'
    const opggPosition = hasPosition ? (MOBILE_POSITION_BY_OPGG[query.position] ?? 'all') : 'none'
    const details =
      snapshot.activePage === null
        ? context.opgg.controller.currentGamePage?.champion
        : snapshot.champion
    const championDetails = details
      ? {
          ...mobileChampionDetailsFromData(details, resolver),
          position: opggPosition
        }
      : null
    const positionOptions = hasPosition
      ? ['all', ...OPGG_RANKED_POSITIONS].map((value) => ({
          label: t(`opgg.filters.positions.${value}`),
          value: MOBILE_POSITION_BY_OPGG[value] ?? value
        }))
      : []
    const overviewState =
      snapshot.activePage === null ? snapshot.overviewState : snapshot.pages[snapshot.activePage]
    const loading = overviewState?.status === 'loading'

    return {
      ...common,
      source: 'opgg',
      effectiveSource: sourceCanRequest ? 'opgg' : null,
      mode: query.mode,
      position: opggPosition,
      region: query.region,
      tier: query.tier,
      patch: snapshot.version,
      tab: snapshot.activePage === null ? 'champions' : 'champion',
      championId: query.championId ?? championDetails?.id ?? null,
      loading,
      unavailable:
        !sourceCanRequest ||
        (!loading && (snapshot.activePage === null ? !snapshot.overview : !snapshot.champion)),
      filters: {
        ...common.filters,
        modes: OPGG_CHAMPION_DATA_MODES.map((mode) => ({
          label: t(`opgg.filters.modes.${mode}`),
          value: mode
        })),
        positions: positionOptions,
        regions: supportsRegion
          ? regionOptions.value.map((item) => ({ label: String(item.label), value: item.value }))
          : [],
        tiers: supportsTier
          ? tierOptions.value.map((item) => ({ label: String(item.label), value: item.value }))
          : [],
        patches: supportsPatch
          ? snapshot.versions.map((patch) => ({ label: patch, value: patch }))
          : []
      },
      champions: mobileChampionsFromData(snapshot.overview, resolver, opggPosition),
      champion: championDetails,
      augments: mobileAugmentsFromData(snapshot.champion, resolver)
    }
  })

  const publish = async () => {
    if (!store.settings.enabled) return
    await lanMobile.publishView(JSON.parse(JSON.stringify(view.value)))
  }

  watchDebounced(
    () => (store.settings.enabled ? view.value : null),
    () => {
      void publish().catch(() => logger.warn('lan-mobile', 'Could not publish champion data'))
    },
    { immediate: true, debounce: 75, maxWait: 250 }
  )

  const navigate = async (command: LanMobileNavigationCommand): Promise<LanMobileCommandResult> => {
    const current = view.value
    const options = current.filters
    const contains = (values: { value: string; disabled?: boolean }[], value: string) =>
      values.some((option) => option.value === value && !option.disabled)

    if (command.type === 'source') {
      if (!contains(options.sources, command.value)) return { ok: false, reason: 'invalid-command' }
      selectSource(command.value)
    } else if (command.type === 'mode') {
      if (!contains(options.modes, command.value)) return { ok: false, reason: 'invalid-command' }
      if (current.source === 'qq101') {
        context.qq101.controller.pages.activate('rankings')
        await context.qq101.controller.changeMode(command.value as Qq101ChampionDataMode)
      } else {
        await context.opgg.controller.update(
          { mode: command.value as OpggChampionDataMode, championId: null },
          null
        )
      }
    } else if (command.type === 'position') {
      if (!contains(options.positions, command.value))
        return { ok: false, reason: 'invalid-command' }
      if (current.source === 'qq101') {
        context.qq101.controller.pages.activate('rankings')
        await context.qq101.controller.changePosition(
          MOBILE_TO_QQ101_POSITION[command.value as ChampionDataPosition]
        )
      } else {
        await context.opgg.controller.update(
          {
            position: MOBILE_TO_OPGG_POSITION[command.value as ChampionDataPosition],
            championId: null
          },
          null
        )
      }
    } else if (command.type === 'region') {
      if (!contains(options.regions, command.value)) return { ok: false, reason: 'invalid-command' }
      await context.opgg.controller.update(
        { region: command.value as OpggRegion, championId: null },
        null
      )
    } else if (command.type === 'tier') {
      if (!contains(options.tiers, command.value)) return { ok: false, reason: 'invalid-command' }
      if (current.source === 'qq101') {
        context.qq101.controller.pages.activate('rankings')
        await context.qq101.controller.changeTier(Number(command.value))
      } else {
        await context.opgg.controller.update(
          { tier: command.value as OpggTierFilter, championId: null },
          null
        )
      }
    } else if (command.type === 'patch') {
      if (!contains(options.patches, command.value)) return { ok: false, reason: 'invalid-command' }
      if (current.source === 'qq101') {
        context.qq101.controller.pages.activate('rankings')
        await context.qq101.controller.changePatch(command.value)
      } else {
        await context.opgg.controller.update({ version: command.value, championId: null }, null)
      }
    } else if (command.type === 'champion') {
      if (!current.champions.some((item) => item.id === command.value))
        return { ok: false, reason: 'invalid-command' }
      if (current.source === 'qq101') {
        const position = toQq101Position(MOBILE_TO_QQ101_POSITION[current.position])
        await context.qq101.controller.selectChampion(command.value, position)
      } else {
        await context.opgg.controller.open(command.value, null)
      }
    } else if (command.type === 'tab') {
      if (command.value === 'champions') {
        if (current.source === 'qq101') context.qq101.controller.pages.activate('rankings')
        else await context.opgg.controller.activate(null)
      } else if (current.championId !== null) {
        if (current.source === 'qq101') {
          const page = context.qq101.controller.pages.currentGamePage
          if (page) context.qq101.controller.pages.activate(page.id)
        } else if (context.opgg.controller.currentGamePageId !== null) {
          await context.opgg.controller.activate(context.opgg.controller.currentGamePageId)
        }
      }
    } else {
      if (current.source === 'qq101') {
        if (current.tab === 'champion') await context.qq101.controller.pages.refresh()
        else await context.qq101.controller.refresh()
      } else {
        await context.opgg.controller.refresh()
      }
    }

    if (current.source === 'qq101') {
      // Source changes are local to this renderer and become visible on the next computed update.
      await Promise.resolve()
    }

    if (view.value.unavailable && command.type !== 'refresh') {
      return { ok: false, reason: 'data-unavailable' }
    }

    const updated = view.value
    const matched =
      command.type === 'refresh' ||
      (command.type === 'source'
        ? updated.source === command.value
        : command.type === 'champion'
          ? updated.championId === command.value && updated.tab === 'champion'
          : command.type === 'tab'
            ? updated.tab === command.value
            : updated[command.type] === command.value)

    return matched ? { ok: true } : { ok: false, reason: 'data-unavailable' }
  }

  lanMobile.onLoadoutApplied((kinds, championId) => {
    if (championId === context.game.championId) {
      kinds.forEach(context.game.markManual)
    }
  })

  lanMobile.onDesktopCommand(async ({ id, command }) => {
    let result: LanMobileCommandResult
    try {
      if (!store.settings.enabled) result = { ok: false, reason: 'service-stopped' }
      else {
        result = await navigate(command)
        await publish()
      }
    } catch {
      result = { ok: false, reason: 'data-unavailable' }
    }
    await lanMobile.completeCommand(id, result).catch(() => {})
  })
}
