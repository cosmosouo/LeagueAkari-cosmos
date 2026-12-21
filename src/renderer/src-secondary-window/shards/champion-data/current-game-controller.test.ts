import { useAutoChampConfigStore } from '@renderer-shared/shards/auto-champ-config/store'
import { useChampionDataAutomationStore } from '@renderer-shared/shards/champion-data-automation/store'
import { useExtraAssetsStore } from '@renderer-shared/shards/extra-assets/store'
import type { LeagueClientRenderer } from '@renderer-shared/shards/league-client'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { createOpggSourceState } from '@secondary-window/opgg/source-context'
import { createQq101SourceState } from '@secondary-window/qq101/source-context'
import type { AramhexDataSource } from '@shared/data-sources/aramhex'
import type { OpggHttpApiAxiosHelper } from '@shared/http-api-axios-helper/opgg'
import type { ChampSelectSession } from '@shared/types/league-client/champ-select'
import type { GameflowSession } from '@shared/types/league-client/gameflow'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'

import { useAramhexCurrentGame } from './aramhex/current-game'
import { CurrentGameController, createCurrentGameState } from './current-game-controller'
import { LoadoutExecutor } from './loadout-executor'
import type { OpggRendererContext } from './opgg/context'
import { useOpggCurrentGame } from './opgg/current-game'
import { OpggChampionDataController } from './opgg/data-controller'
import { OpggChampionDataLoader } from './opgg/data-loader'
import { useQq101CurrentGame } from './qq101/current-game'
import { Qq101ChampionDataController } from './qq101/data-controller'
import type { Qq101ChampionDataLoader } from './qq101/data-loader'
import {
  type AutomaticLoadoutSourceId,
  type BindCurrentGameSource,
  loadoutStatus
} from './source-contract'
import { useChampionDataStore } from './store'

vi.mock('@renderer-shared/i18n', () => ({ i18next: { t: (key: string) => key } }))
vi.mock('@renderer-shared/shards', () => ({
  useInstance: () => ({ warn: vi.fn() })
}))

const rune = {
  primaryStyleId: 8000,
  secondaryStyleId: 8100,
  primaryRuneIds: [8005, 9111, 9104, 8014],
  secondaryRuneIds: [8126, 8138],
  statShardIds: [5008, 5008, 5001]
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function setup(overrides: Partial<Record<AutomaticLoadoutSourceId, BindCurrentGameSource>> = {}) {
  setActivePinia(createPinia())
  const store = useChampionDataStore()
  const opggState = createOpggSourceState()
  const qq101State = createQq101SourceState()
  const game = createCurrentGameState()
  const client = useLeagueClientStore()
  const presets = useAutoChampConfigStore()
  const automation = useChampionDataAutomationStore()
  client.gameData.champions = Object.fromEntries(
    Array.from({ length: 22 }, (_, index) => [
      index + 1,
      { id: index + 1, name: String(index + 1) }
    ])
  ) as typeof client.gameData.champions
  client.connectionState = 'connected'
  client.gameflow.phase = 'ChampSelect'
  client.gameflow.session = {
    gameData: {
      gameId: 42,
      teamOne: [],
      teamTwo: [],
      playerChampionSelections: [],
      queue: {
        id: 420,
        type: 'RANKED_SOLO_5x5',
        gameMode: 'CLASSIC',
        gameTypeConfig: { pickMode: 'DraftModeSinglePickStrategy' }
      }
    }
  } as unknown as GameflowSession
  automation.canAutoApplyRunes = true
  presets.isReady = true
  store.opgg.enabled = true
  store.qq101.enabled = true

  const perks = {
    getPerkInventory: vi.fn(async () => ({ data: { canAddCustomPage: true } })),
    postPerkPage: vi.fn(async () => ({ data: { id: 100 } })),
    getPerkPages: vi.fn(async () => ({ data: [{ id: 99 }] })),
    putPage: vi.fn(async (_page: unknown) => {}),
    putCurrentPage: vi.fn(async (_id: number) => {})
  }
  const champSelectApi = {
    getMySelections: vi.fn(async () => ({ data: { spell1Id: 4, spell2Id: 14 } })),
    setSummonerSpells: vi.fn(async () => {})
  }
  const chatApi = {
    chatSend: vi.fn(async () => {})
  }
  const writeItemSetsToDisk = vi.fn(async (_items: unknown[], _clearPrevious?: boolean) => {})
  const transport = {
    api: { perks, champSelect: champSelectApi, chat: chatApi },
    writeItemSetsToDisk
  } as unknown as LeagueClientRenderer
  const runes = new LoadoutExecutor(transport, { warn: vi.fn() }, game.markManual)
  const stats = { play: 100, win_rate: 0.5, pick_rate: 0.1, ban_rate: 0, kda: 3, tier: 1, rank: 1 }
  const summary = (id: number) => ({ id, average_stats: stats, roles: [], positions: [] })
  const recommendedRune = {
    id: 1,
    primary_page_id: 8000,
    secondary_page_id: 8100,
    primary_rune_ids: rune.primaryRuneIds,
    secondary_rune_ids: rune.secondaryRuneIds,
    stat_mod_ids: rune.statShardIds,
    play: 100,
    win: 50,
    pick_rate: 1
  }
  const api = {
    getChampionVersions: vi.fn(async () => ({ data: { data: ['16.21'] } })),
    getAramMayhemTiers: vi.fn(async () => ({
      data: { data: [{ champion_id: 1, rank: 1, tier: 0 }] }
    })),
    getAramMayhemChampionAugments: vi.fn(async () => ({ data: { data: [] } })),
    getMetaAugments: vi.fn(async () => ({ data: { data: [] } })),
    getAramChampion: vi.fn(async () => ({
      data: {
        data: {
          summary: summary(1),
          summoner_spells: [{ ids: [4, 32], play: 100, win: 55, pick_rate: 0.7 }],
          core_items: [{ ids: [3115], play: 100, win: 60, pick_rate: 0.5 }],
          runes: [recommendedRune],
          starter_items: [],
          last_items: [],
          boots: [],
          counters: [],
          skill_masteries: []
        }
      }
    })),
    getArenaChampions: vi.fn(async () => ({ data: { data: [], meta: { version: '16.21' } } })),
    getRankedChampions: vi.fn(async () => ({
      data: { data: [summary(1), summary(2)], meta: { version: '16.21' } }
    })),
    getRankedChampion: vi.fn(async (_region: unknown, id: number) => ({
      data: {
        data: {
          summary: summary(id),
          runes: [recommendedRune],
          summoner_spells: [{ ids: [4, 14], play: 100, win: 55, pick_rate: 0.7 }],
          core_items: [{ ids: [3040, 3121], play: 100, win: 60, pick_rate: 0.5 }],
          starter_items: [],
          last_items: [],
          boots: [],
          counters: [],
          skill_masteries: []
        },
        meta: { version: '16.21' }
      }
    }))
  }
  const context = {
    get canRequest() {
      return useChampionDataStore().sourceStates.opgg.canRequest
    },

    state: opggState,
    settings: store.settings,
    leagueClient: client,
    client: transport,
    extraAssets: useExtraAssetsStore(),
    resources: { augments: { rarities: new Map() } },
    logger: { warn: vi.fn() },
    ipc: { call: vi.fn(async () => {}) }
  } as unknown as OpggRendererContext
  const opgg = new OpggChampionDataController(
    context,
    new OpggChampionDataLoader(api as unknown as OpggHttpApiAxiosHelper, context.logger),
    runes
  )
  const qqLoader = {
    loadPatches: vi.fn(async () => [{ name: '16.21' }]),
    loadMayhemDetails: vi.fn(async () => ({
      starting: [],
      boots: [],
      items: [],
      builds: [],
      core: [{ itemIds: [3115, 6653] }]
    })),
    loadMayhemSummary: vi.fn(async () => ({ champions: [] })),
    loadRiftSection: vi.fn(async (key: string) => {
      if (key === 'positions') {
        return { positions: [{ position: 'MIDDLE', share: 1 }] }
      }
      if (key === 'runes') {
        return { pages: [rune], date: '', championId: 1 }
      }
      if (key === 'summonerSpells') {
        return { recommendations: [{ summonerSpellIds: [4, 14] }] }
      }
      if (key === 'build') {
        return {
          slots: {
            starting: [],
            boots: [],
            core: [{ itemIds: [3115] }],
            fourth: [],
            fifth: [],
            sixth: []
          }
        }
      }
      return {}
    })
  }
  const qqSource = new Qq101ChampionDataController(
    {
      ...context,
      state: qq101State,

      get canRequest() {
        return store.sourceStates.qq101.canRequest
      }
    },
    qqLoader as unknown as Qq101ChampionDataLoader,
    runes
  )
  const qq101 = qqSource.pages
  const controller = new CurrentGameController(
    context,
    game,
    {
      opgg: (input) => useOpggCurrentGame(input, opgg),
      qq101: (input) => useQq101CurrentGame(input, qq101),
      aramhex: () => () => loadoutStatus('unsupported-mode'),
      ...overrides
    },
    runes
  )
  const select = (id: number, locked = true, position = 'middle') => {
    client.champSelect.session = {
      gameId: 42,
      localPlayerCellId: 0,
      isSpectating: false,
      allowRerolling: false,
      myTeam: [
        {
          cellId: 0,
          championId: id,
          championPickIntent: id,
          assignedPosition: position
        }
      ],
      actions: [[{ actorCellId: 0, type: 'pick', championId: id, completed: locked }]]
    } as unknown as ChampSelectSession
  }
  const scope = effectScope()
  const openWindow = () => scope.run(() => controller.setup())
  const closeWindow = () => scope.stop()

  onTestFinished(() => {
    closeWindow()
    runes.dispose()
    opgg.cancelAll(true)
    qq101.clear()
    setActivePinia(undefined)
  })
  return {
    store,
    opggState,
    qq101State,
    game,
    client,
    presets,
    automation,
    perks,
    champSelectApi,
    chatApi,
    writeItemSetsToDisk,
    runes,
    api,
    qqLoader,
    opgg,
    qq101,
    qqSource,
    controller,
    openWindow,
    closeWindow,
    select
  }
}

describe('current game pages and loadout automation', () => {
  it('falls back when the preferred source is disabled and does not reapply when it returns', async () => {
    const f = setup()
    const inventory = deferred<{ data: { canAddCustomPage: boolean } }>()
    f.perks.getPerkInventory.mockReturnValueOnce(inventory.promise)

    f.select(1)
    f.openWindow()

    await vi.waitFor(() => expect(f.perks.getPerkInventory).toHaveBeenCalledOnce())

    f.store.qq101.enabled = false

    await vi.waitFor(() => expect(f.game.loadouts.opgg?.runes.status).toBe('ready'))
    expect(f.store.effectiveDefaultSource).toBe('opgg')
    expect(f.qq101.currentGamePage).toBeNull()

    inventory.resolve({ data: { canAddCustomPage: true } })

    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.perks.getPerkInventory).toHaveBeenCalledTimes(2)
    expect(f.perks.putPage).toHaveBeenCalledOnce()

    f.store.qq101.enabled = true

    await vi.waitFor(() => expect(f.game.loadouts.qq101?.runes.status).toBe('ready'))
    expect(f.store.effectiveDefaultSource).toBe('qq101')
    expect(f.store.settings.sourcePreferences.defaultSource).toBe('qq101')
    expect(f.perks.putPage).toHaveBeenCalledOnce()
  })

  it('applies QQ101 runes and items immediately, then spells once they arrive using the Flash preference', async () => {
    const f = setup()
    const spells = deferred<{ recommendations: { summonerSpellIds: number[] }[] }>()
    const load = f.qqLoader.loadRiftSection.getMockImplementation()!
    f.qqLoader.loadRiftSection.mockImplementation((key) =>
      key === 'summonerSpells' ? spells.promise : load(key)
    )
    f.store.settings.sourcePreferences = {
      ...f.store.settings.sourcePreferences,
      defaultSource: 'qq101'
    }
    f.select(1)
    f.openWindow()

    await vi.waitFor(() => expect(f.perks.putCurrentPage).toHaveBeenCalledOnce())
    expect(f.champSelectApi.setSummonerSpells).not.toHaveBeenCalled()
    expect(f.writeItemSetsToDisk).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          associatedChampions: [1],
          blocks: [expect.objectContaining({ items: [{ id: '3115', count: 1 }] })]
        })
      ],
      false
    )
    expect(f.game.loadouts.qq101).toMatchObject({
      runes: { status: 'ready', value: { primaryStyleId: 8000 } },
      summonerSpells: { status: 'loading' }
    })
    await vi.waitFor(() =>
      expect(f.game.loadouts.opgg?.summonerSpells).toEqual({
        status: 'ready',
        value: { spell1Id: 4, spell2Id: 14 }
      })
    )

    f.store.settings.flashPosition = 'f'
    spells.resolve({ recommendations: [{ summonerSpellIds: [4, 14] }] })
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.champSelectApi.setSummonerSpells).toHaveBeenCalledWith({ spell1Id: 14, spell2Id: 4 })
    expect(f.perks.putPage).toHaveBeenCalledOnce()
    expect(f.writeItemSetsToDisk).toHaveBeenCalledOnce()
  })

  it('imports the QQ101 Mayhem build independently of unsupported rune and spell pages', async () => {
    const f = setup()
    f.store.opgg.enabled = false
    f.client.gameflow.session!.gameData.queue.gameMode = 'KIWI'
    f.select(1, true, '')
    f.openWindow()
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.perks.getPerkInventory).not.toHaveBeenCalled()
    expect(f.champSelectApi.getMySelections).not.toHaveBeenCalled()
    expect(f.writeItemSetsToDisk).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          associatedChampions: [1],
          blocks: [
            expect.objectContaining({
              items: [
                { id: '3115', count: 1 },
                { id: '6653', count: 1 }
              ]
            })
          ]
        })
      ],
      false
    )
  })

  it('uses the OP.GG ARAM spell reference with the default QQ101 Mayhem builds', async () => {
    const f = setup()
    f.store.settings.sourcePreferences = {
      ...f.store.settings.sourcePreferences,
      defaultSource: 'qq101'
    }
    f.client.gameflow.session!.gameData.queue.gameMode = 'KIWI'
    f.client.gameflow.session!.map = {
      properties: { suppressRunesMasteriesPerks: true }
    } as GameflowSession['map']
    f.select(1, true, '')
    f.openWindow()
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.game.mayhemRunesDisabled).toBe(true)
    expect(f.perks.getPerkInventory).not.toHaveBeenCalled()
    expect(f.champSelectApi.setSummonerSpells).toHaveBeenCalledWith({ spell1Id: 4, spell2Id: 32 })
    expect(f.writeItemSetsToDisk).toHaveBeenCalledOnce()
    expect(f.writeItemSetsToDisk.mock.calls[0][0][0]).toMatchObject({
      blocks: [{ items: [{ id: '3115' }, { id: '6653' }] }]
    })
  })

  it('waits for Mayhem map permissions and applies only the missing rune page once allowed', async () => {
    const f = setup()
    const session = f.client.gameflow.session!
    session.gameData.queue.id = 2400
    f.select(1, true, '')
    f.openWindow()

    await vi.waitFor(() => expect(f.writeItemSetsToDisk).toHaveBeenCalledOnce())
    expect(f.game.mayhemRunesDisabled).toBeUndefined()
    expect(f.perks.getPerkInventory).not.toHaveBeenCalled()

    f.client.gameflow.session = {
      ...session,
      map: { properties: { suppressRunesMasteriesPerks: false } } as GameflowSession['map']
    }
    await vi.waitFor(() => expect(f.perks.putCurrentPage).toHaveBeenCalledWith(100))
    expect(f.perks.putPage).toHaveBeenCalledOnce()
    expect(f.champSelectApi.setSummonerSpells).toHaveBeenCalledOnce()
    expect(f.writeItemSetsToDisk).toHaveBeenCalledOnce()
  })

  it.each(['opgg', 'qq101'] as const)(
    'activates the complete Mayhem reference when the map permits runes with %s',
    async (defaultSource) => {
      const f = setup()
      f.store.settings.sourcePreferences = { ...f.store.settings.sourcePreferences, defaultSource }
      f.client.gameflow.session!.map = {
        gameMode: 'KIWI',
        properties: { suppressRunesMasteriesPerks: false }
      } as GameflowSession['map']
      f.select(1, true, '')
      f.client.champSelect.session!.actions = []
      f.openWindow()
      await vi.waitFor(() => expect(f.perks.putCurrentPage).toHaveBeenCalledWith(100))
      expect(f.game.mayhemRunesDisabled).toBe(false)
      expect(f.perks.putPage).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 100,
          primaryStyleId: 8000,
          subStyleId: 8100,
          selectedPerkIds: [...rune.primaryRuneIds, ...rune.secondaryRuneIds, ...rune.statShardIds]
        })
      )
      expect(f.champSelectApi.setSummonerSpells).toHaveBeenCalledOnce()
      expect(f.writeItemSetsToDisk).toHaveBeenCalledOnce()
    }
  )

  it('cancels pending rune writes when queue 2400 suppresses perks', async () => {
    const f = setup()
    const inventory = deferred<{ data: { canAddCustomPage: boolean } }>()
    f.perks.getPerkInventory.mockReturnValueOnce(inventory.promise)
    const session = f.client.gameflow.session!
    session.gameData.queue.id = 2400
    session.map = { properties: { suppressRunesMasteriesPerks: false } } as GameflowSession['map']
    f.select(1, true, '')
    f.openWindow()
    await vi.waitFor(() => expect(f.perks.getPerkInventory).toHaveBeenCalledOnce())
    f.client.gameflow.session = {
      ...session,
      map: {
        ...session.map,
        properties: { ...session.map.properties, suppressRunesMasteriesPerks: true }
      }
    }
    await nextTick()
    inventory.resolve({ data: { canAddCustomPage: true } })
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.game.mayhemRunesDisabled).toBe(true)
    expect(f.perks.putPage).not.toHaveBeenCalled()
    expect(f.perks.putCurrentPage).not.toHaveBeenCalled()
    expect(f.writeItemSetsToDisk).toHaveBeenCalledOnce()
    expect(f.champSelectApi.setSummonerSpells).toHaveBeenCalledOnce()
  })

  it('retries failed spell and item writes without reapplying successful recommendations', async () => {
    const f = setup()
    f.champSelectApi.setSummonerSpells.mockRejectedValueOnce(new Error('spell update failed'))
    f.writeItemSetsToDisk.mockRejectedValueOnce(new Error('item set failed'))
    f.select(1)
    f.openWindow()
    await vi.waitFor(() =>
      expect(f.game.automation).toMatchObject({ status: 'error', reason: 'apply' })
    )
    f.controller.retryApplication()
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.champSelectApi.setSummonerSpells).toHaveBeenCalledTimes(2)
    expect(f.writeItemSetsToDisk).toHaveBeenCalledTimes(2)
    expect(f.perks.putPage).toHaveBeenCalledOnce()
  })

  it('discards pending spell reads when the champion changes and protects a manual item import', async () => {
    const f = setup()
    const selection = deferred<{ data: { spell1Id: number; spell2Id: number } }>()
    f.champSelectApi.getMySelections.mockReturnValueOnce(selection.promise)
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.champSelectApi.getMySelections).toHaveBeenCalledOnce())
    f.select(2, false)
    await nextTick()
    await f.runes.setItemSet({
      uid: 'akari1-manual',
      title: 'Manual',
      groups: [{ title: 'Core', itemIds: [3115] }]
    })
    selection.resolve({ data: { spell1Id: 4, spell2Id: 14 } })
    f.select(2)
    await vi.waitFor(() => expect(f.champSelectApi.getMySelections).toHaveBeenCalledTimes(2))
    expect(f.champSelectApi.setSummonerSpells).toHaveBeenCalledOnce()
    expect(f.writeItemSetsToDisk).toHaveBeenCalledTimes(2)
    expect(f.writeItemSetsToDisk.mock.calls[1][0][0]).toMatchObject({ uid: 'akari1-manual' })
  })

  it('respects a saved lane spell preset independently of the rune preset', async () => {
    const f = setup()
    f.presets.settings.enabled = true
    f.presets.settings.summonerSpells = { 1: { 'ranked-middle': { spell1Id: 4, spell2Id: 12 } } }
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.perks.putCurrentPage).toHaveBeenCalledOnce())
    expect(f.champSelectApi.getMySelections).not.toHaveBeenCalled()
    expect(f.writeItemSetsToDisk).toHaveBeenCalledOnce()
  })

  it.each(['binding', 'reading'])(
    'falls back to OP.GG after a QQ101 %s failure',
    async (failure) => {
      const fail = () => {
        throw new Error('source failed')
      }
      const f = setup({
        qq101: failure === 'binding' ? fail : () => fail
      })
      f.select(1)
      f.openWindow()

      await vi.waitFor(() => expect(f.game.loadouts.opgg?.runes.status).toBe('ready'))
      await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
      expect(f.perks.putPage).toHaveBeenCalledOnce()
      expect(f.game.loadouts.qq101?.runes.status).toBe('load-error')
    }
  )

  it('shares loaded page data, waits for lock, uses QQ101 first and preserves ordinary pages', async () => {
    const f = setup()
    f.select(1, false)
    f.openWindow()
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.status).toBe('ready'))
    await vi.waitFor(() => expect(f.qq101.currentGamePage?.view?.mode).toBe('ranked'))
    expect(f.perks.putCurrentPage).not.toHaveBeenCalled()
    expect(f.writeItemSetsToDisk).not.toHaveBeenCalled()
    expect(f.champSelectApi.getMySelections).not.toHaveBeenCalled()
    expect(f.game.automation).toMatchObject({ status: 'waiting', reason: 'lock' })
    const id = f.opgg.currentGamePageId!
    await f.opgg.open(1, id)
    const ordinary = f.opggState.snapshot.activePage!
    expect(ordinary).not.toBe(id)
    f.select(1, true)
    await vi.waitFor(() => expect(f.perks.putCurrentPage).toHaveBeenCalledOnce())
    expect(f.qqLoader.loadPatches).toHaveBeenCalledOnce()
    expect(f.api.getRankedChampion).toHaveBeenCalledTimes(2) // One managed and one deliberately independent ordinary page.
    await f.opgg.refresh(id)
    f.automation.canAutoApplyRunes = false
    await nextTick()
    f.automation.canAutoApplyRunes = true
    await nextTick()
    expect(f.perks.putCurrentPage).toHaveBeenCalledOnce()
    expect(f.champSelectApi.setSummonerSpells).toHaveBeenCalledOnce()
    expect(f.writeItemSetsToDisk).toHaveBeenCalledOnce()
    expect(f.writeItemSetsToDisk).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          uid: 'akari1-auto',
          associatedChampions: [1],
          blocks: [
            expect.objectContaining({
              items: [{ id: '3115', count: 1 }]
            })
          ]
        })
      ],
      false
    )
    f.client.gameflow.phase = 'InProgress'
    await nextTick()
    expect(f.opgg.currentGamePageId).toBe(id)
    f.client.gameflow.phase = 'PreEndOfGame'
    await nextTick()
    expect(f.opgg.currentGamePageId).toBeNull()
    expect(f.qq101.currentGamePage).toBeNull()
    expect(f.opggState.snapshot.openedPages).toEqual([ordinary])
  })

  it('updates a stable page on swaps and uses the assigned lane for flex', async () => {
    const f = setup()
    f.client.gameflow.session!.gameData.queue.id = 440
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.perks.putCurrentPage).toHaveBeenCalledOnce())
    const opggId = f.opgg.currentGamePageId
    const qqId = f.qq101.currentGamePage!.id
    expect(f.opgg.currentGamePage?.query).toMatchObject({ mode: 'flex', position: 'mid' })
    f.select(2)
    await vi.waitFor(() => expect(f.perks.putCurrentPage).toHaveBeenCalledTimes(2))
    expect(f.opgg.currentGamePageId).toBe(opggId)
    expect(f.qq101.currentGamePage!.id).toBe(qqId)
    expect(f.opgg.currentGamePage?.query.championId).toBe(2)
  })

  it('keeps managed pages and the application record when game IDs change across retained phases', async () => {
    const f = setup()
    f.client.gameflow.session!.gameData.gameId = 41
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    await vi.waitFor(() =>
      expect(f.qq101.currentGamePage?.view).toMatchObject({
        mode: 'ranked',
        sections: { runes: { status: 'ready' } }
      })
    )
    const opggId = f.opgg.currentGamePageId
    const qqId = f.qq101.currentGamePage!.id

    // The live client kept the previous game ID until just before GameStart.
    // IDs can also be absent or arrive out of order while phases advance.
    for (const [phase, gameId] of [
      ['ChampSelect', 42],
      ['GameStart', 41],
      ['InProgress', 0],
      ['Reconnect', 43]
    ] as const) {
      f.client.gameflow.session = {
        ...f.client.gameflow.session!,
        phase,
        gameData: { ...f.client.gameflow.session!.gameData, gameId }
      }
      f.client.gameflow.phase = phase
      if (phase !== 'ChampSelect') {
        f.client.champSelect.session = null
      }
      await nextTick()

      expect(f.opgg.currentGamePageId).toBe(opggId)
      expect(f.opgg.currentGamePage?.status).toBe('ready')
      expect(f.qq101.currentGamePage?.id).toBe(qqId)
      expect(f.qq101.currentGamePage?.view).toMatchObject({
        mode: 'ranked',
        sections: { runes: { status: 'ready' } }
      })
      expect(f.game.automation).toEqual(
        phase === 'ChampSelect' ? { status: 'applied' } : { status: 'inactive', reason: 'in-game' }
      )
    }
    expect(f.api.getRankedChampion).toHaveBeenCalledOnce()
    expect(f.qqLoader.loadPatches).toHaveBeenCalledOnce()
    expect(f.perks.putPage).toHaveBeenCalledOnce()
  })

  it('starts a fresh lifecycle after an ending phase even when the hero and game ID are unchanged', async () => {
    const f = setup()
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    const opggId = f.opgg.currentGamePageId
    const qqId = f.qq101.currentGamePage!.id

    f.client.gameflow.phase = 'EndOfGame'
    await nextTick()
    expect(f.opgg.currentGamePage).toBeNull()
    expect(f.qq101.currentGamePage).toBeNull()

    f.select(1)
    f.client.gameflow.phase = 'ChampSelect'
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.opgg.currentGamePageId).not.toBe(opggId)
    expect(f.qq101.currentGamePage!.id).not.toBe(qqId)
    expect(f.perks.putPage).toHaveBeenCalledTimes(2)
  })

  it('keeps a pending application and loaded pages across unrelated client snapshot updates', async () => {
    const f = setup()
    const inventory = deferred<{ data: { canAddCustomPage: boolean } }>()
    f.perks.getPerkInventory.mockReturnValueOnce(inventory.promise)
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.perks.getPerkInventory).toHaveBeenCalledOnce())
    await vi.waitFor(() =>
      expect(f.qq101.currentGamePage?.view).toMatchObject({
        mode: 'ranked',
        sections: { runes: { status: 'ready' } }
      })
    )
    const opggPage = f.opgg.currentGamePage
    const qqPage = f.qq101.currentGamePage

    const session = f.client.champSelect.session!
    f.client.champSelect.session = {
      ...session,
      counter: 10,
      myTeam: [...session.myTeam, { ...session.myTeam[0], cellId: 1, championId: 2 }]
    }
    f.client.gameflow.session = {
      ...f.client.gameflow.session!,
      gameData: { ...f.client.gameflow.session!.gameData, gameId: 999 }
    }
    f.client.gameData.champions = { ...f.client.gameData.champions }
    await nextTick()
    expect(f.game.automation.status).toBe('applying')
    expect(f.opgg.currentGamePage).toBe(opggPage)
    expect(f.qq101.currentGamePage).toBe(qqPage)

    inventory.resolve({ data: { canAddCustomPage: true } })
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.perks.getPerkInventory).toHaveBeenCalledOnce()
    expect(f.perks.putPage).toHaveBeenCalledOnce()
    expect(f.api.getRankedChampion).toHaveBeenCalledOnce()
    expect(f.qqLoader.loadPatches).toHaveBeenCalledOnce()
  })

  it('closes a previously locked page and cancels its pending write when the champion ID becomes zero', async () => {
    const f = setup()
    const inventory = deferred<{ data: { canAddCustomPage: boolean } }>()
    f.perks.getPerkInventory.mockReturnValueOnce(inventory.promise)
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.perks.getPerkInventory).toHaveBeenCalledOnce())
    const id = f.opgg.currentGamePageId

    f.select(0, false, '')
    await nextTick()
    expect(f.opgg.currentGamePage).toBeNull()
    expect(f.qq101.currentGamePage).toBeNull()
    expect(f.game.automation).toMatchObject({ status: 'waiting', reason: 'champion' })
    inventory.resolve({ data: { canAddCustomPage: true } })

    f.select(1)
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.opgg.currentGamePageId).not.toBe(id)
    expect(f.perks.postPerkPage).toHaveBeenCalledOnce()
    expect(f.perks.putPage).toHaveBeenCalledOnce()
  })

  it('keeps the pending QQ101 task when lower-priority OP.GG preferences and data change', async () => {
    const f = setup()
    const inventory = deferred<{ data: { canAddCustomPage: boolean } }>()
    f.perks.getPerkInventory.mockReturnValueOnce(inventory.promise)
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.perks.getPerkInventory).toHaveBeenCalledOnce())

    f.store.settings.automation = {
      ...f.store.settings.automation,
      opgg: { region: 'kr', tier: 'gold_plus' }
    }
    await vi.waitFor(() =>
      expect(f.opgg.currentGamePage).toMatchObject({
        status: 'ready',
        query: { region: 'kr', tier: 'gold_plus' }
      })
    )
    f.store.opgg.enabled = false
    await nextTick()
    expect(f.opgg.currentGamePage).toBeNull()

    inventory.resolve({ data: { canAddCustomPage: true } })
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.perks.getPerkInventory).toHaveBeenCalledOnce()
    expect(f.perks.putPage).toHaveBeenCalledOnce()
    expect(f.qqLoader.loadPatches).toHaveBeenCalledOnce()
  })

  it.each(['query', 'source', 'position'] as const)(
    'replaces a pending task after its %s changes even when the recommended runes stay the same',
    async (change) => {
      const f = setup()
      const inventory = deferred<{ data: { canAddCustomPage: boolean } }>()
      f.perks.getPerkInventory.mockReturnValueOnce(inventory.promise)
      f.select(1)
      f.openWindow()
      await vi.waitFor(() => expect(f.perks.getPerkInventory).toHaveBeenCalledOnce())

      if (change === 'query') {
        f.store.settings.automation = {
          ...f.store.settings.automation,
          qq101: { tier: 7 }
        }
        await vi.waitFor(() =>
          expect(f.qq101.currentGamePage).toMatchObject({
            query: { tier: 7 },
            view: { mode: 'ranked', sections: { runes: { status: 'ready' } } }
          })
        )
      } else if (change === 'source') {
        f.store.qq101.enabled = false
        await vi.waitFor(() =>
          expect(f.opgg.currentGamePage).toMatchObject({
            status: 'ready',
            query: { championId: 1 }
          })
        )
      } else {
        f.select(1, true, 'top')
        await vi.waitFor(() =>
          expect(f.qq101.currentGamePage).toMatchObject({
            query: { position: 'TOP' },
            view: { mode: 'ranked', sections: { runes: { status: 'ready' } } }
          })
        )
      }

      inventory.resolve({ data: { canAddCustomPage: true } })
      await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
      expect(f.perks.getPerkInventory).toHaveBeenCalledTimes(2)
      expect(f.perks.postPerkPage).toHaveBeenCalledOnce()
      expect(f.perks.putPage).toHaveBeenCalledOnce()
    }
  )

  it('keeps pages up to date while automatic writes are disabled and resumes when allowed', async () => {
    const f = setup()
    f.automation.canAutoApplyRunes = false
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.status).toBe('ready'))
    expect(f.game.automation).toEqual({ status: 'inactive', reason: 'disabled' })
    expect(f.perks.postPerkPage).not.toHaveBeenCalled()
    f.automation.canAutoApplyRunes = true
    await vi.waitFor(() => expect(f.perks.putCurrentPage).toHaveBeenCalledOnce())
    f.automation.canAutoApplyRunes = false
    f.select(2)
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.query.championId).toBe(2))
    expect(f.game.automation).toEqual({ status: 'inactive', reason: 'disabled' })
    expect(f.perks.putCurrentPage).toHaveBeenCalledOnce()
  })

  it.each(['missing-position', 'preset'] as const)(
    'explains %s without writing',
    async (reason) => {
      const f = setup()
      if (reason === 'preset') {
        f.presets.settings.enabled = true
        f.presets.settings.runesV2 = {
          1: { 'ranked-default': { primaryStyleId: 8000, subStyleId: 8100, selectedPerkIds: [] } }
        }
      }
      f.select(1, true, reason === 'missing-position' ? '' : 'middle')
      f.openWindow()
      await nextTick()
      expect(f.game.automation).toEqual({ status: 'skipped', reason })
      expect(f.opgg.currentGamePage).not.toBeNull()
      expect(f.qq101.currentGamePage).not.toBeNull()
      expect(f.perks.getPerkInventory).not.toHaveBeenCalled()
    }
  )

  it('leaves rankings active and makes no requests when neither source supports the mode', async () => {
    const f = setup()
    f.client.gameflow.session!.gameData.queue.gameMode = 'UNKNOWN'
    f.select(1)
    f.openWindow()
    await nextTick()

    expect(f.opgg.currentGamePage).toBeNull()
    expect(f.qq101.currentGamePage).toBeNull()
    expect(f.opggState.snapshot.activePage).toBeNull()
    expect(f.qq101State.pages.activeId).toBe('rankings')
    expect(f.api.getChampionVersions).not.toHaveBeenCalled()
    expect(f.qqLoader.loadPatches).not.toHaveBeenCalled()
    expect(f.perks.getPerkInventory).not.toHaveBeenCalled()
  })

  it('keeps the supported Arena page and returns the other source to its ordinary tab', async () => {
    const f = setup()
    f.select(1, false)
    f.openWindow()
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.status).toBe('ready'))
    const opggId = f.opgg.currentGamePageId
    const qqId = f.qq101.currentGamePage!.id
    await f.qq101.openChampion(2, 'MIDDLE', qqId)
    const ordinary = f.qq101State.pages.activeId
    f.qq101.activate(qqId)
    const qqLoads = f.qqLoader.loadPatches.mock.calls.length

    const session = f.client.gameflow.session!
    f.client.gameflow.session = {
      ...session,
      gameData: { ...session.gameData, queue: { ...session.gameData.queue, gameMode: 'CHERRY' } }
    }
    f.select(1)
    await vi.waitFor(() => expect(f.api.getArenaChampions).toHaveBeenCalledOnce())
    expect(f.opgg.currentGamePageId).toBe(opggId)
    expect(f.opgg.currentGamePage?.query.mode).toBe('arena')
    expect(f.qq101.currentGamePage).toBeNull()
    expect(f.qq101State.pages.activeId).toBe(ordinary)
    expect(f.qqLoader.loadPatches).toHaveBeenCalledTimes(qqLoads)
    expect(f.game.automation).toMatchObject({ status: 'skipped', reason: 'unsupported-mode' })
    expect(f.perks.getPerkInventory).not.toHaveBeenCalled()
  })

  it('waits for saved presets to synchronize before any automatic write', async () => {
    const f = setup()
    f.presets.isReady = false
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.status).toBe('ready'))
    expect(f.game.automation).toEqual({ status: 'waiting', reason: 'presets' })
    expect(f.perks.getPerkInventory).not.toHaveBeenCalled()
    expect(f.champSelectApi.getMySelections).not.toHaveBeenCalled()
    expect(f.writeItemSetsToDisk).not.toHaveBeenCalled()
    f.presets.settings.enabled = true
    f.presets.settings.runesV2 = {
      1: { 'ranked-middle': { primaryStyleId: 8000, subStyleId: 8100, selectedPerkIds: [] } }
    }
    f.presets.isReady = true
    await vi.waitFor(() => expect(f.champSelectApi.setSummonerSpells).toHaveBeenCalledOnce())
    expect(f.writeItemSetsToDisk).toHaveBeenCalledOnce()
    expect(f.perks.getPerkInventory).not.toHaveBeenCalled()
    expect(f.game.automation).toMatchObject({ status: 'skipped', reason: 'preset' })
  })

  it('separates data retry from write retry without refetching available recommendations', async () => {
    const f = setup()
    f.store.qq101.enabled = false
    f.api.getRankedChampion.mockRejectedValueOnce(new Error('offline'))
    f.select(1)
    f.openWindow()
    await vi.waitFor(() =>
      expect(f.game.automation).toMatchObject({ status: 'error', reason: 'load' })
    )
    expect(f.perks.getPerkInventory).not.toHaveBeenCalled()
    f.perks.putPage.mockRejectedValueOnce(new Error('write failed'))
    await f.opgg.refresh(f.opgg.currentGamePageId)
    await vi.waitFor(() =>
      expect(f.game.automation).toMatchObject({ status: 'error', reason: 'apply' })
    )
    const reads = f.api.getRankedChampion.mock.calls.length
    f.perks.putCurrentPage.mockRejectedValueOnce(new Error('activation failed'))
    f.controller.retryApplication()
    await vi.waitFor(() =>
      expect(f.game.automation).toMatchObject({
        status: 'error',
        reason: 'apply',
        message: expect.stringContaining('activation failed')
      })
    )
    f.controller.retryApplication()
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.api.getRankedChampion).toHaveBeenCalledTimes(reads)
    expect(f.perks.postPerkPage).toHaveBeenCalledOnce()
    expect(f.perks.putPage).toHaveBeenCalledTimes(2)
    expect(f.perks.putCurrentPage.mock.calls).toEqual([[100], [100]])
  })

  it('stays idle after canceling the managed OP.GG request until the user refreshes', async () => {
    const f = setup()
    f.store.qq101.enabled = false
    f.select(1, false)
    f.openWindow()
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.status).toBe('ready'))

    const load = f.api.getRankedChampion.getMockImplementation()!
    const held = deferred<Awaited<ReturnType<typeof load>>>()
    f.api.getRankedChampion.mockReturnValueOnce(held.promise)
    const pageId = f.opgg.currentGamePageId!
    const refresh = f.opgg.refresh(pageId)
    await vi.waitFor(() => expect(f.api.getRankedChampion).toHaveBeenCalledTimes(2))
    f.opgg.cancel(pageId)
    held.resolve(await load('global', 1))
    await refresh
    f.select(1)
    await nextTick()
    expect(f.game.automation).toMatchObject({ status: 'waiting', reason: 'refresh' })
    expect(f.game.loadouts.opgg?.runes.status).toBe('idle')
    expect(f.perks.putPage).not.toHaveBeenCalled()

    await f.opgg.refresh(pageId)
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
  })

  it('falls back from empty QQ101 data to OP.GG', async () => {
    const f = setup()
    f.qqLoader.loadRiftSection.mockImplementation(async (key) =>
      key === 'positions' ? { positions: [{ position: 'MIDDLE', share: 1 }] } : {}
    )
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.qq101.currentGamePage?.query).toMatchObject({ patch: '16.21' })
    expect(f.perks.putCurrentPage).toHaveBeenCalledOnce()
    expect(f.champSelectApi.setSummonerSpells).toHaveBeenCalledWith({
      spell1Id: 4,
      spell2Id: 14
    })
    expect(f.writeItemSetsToDisk).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          uid: 'akari1-auto',
          blocks: [
            expect.objectContaining({
              items: [
                { id: '3003', count: 1 },
                { id: '3119', count: 1 }
              ]
            })
          ]
        })
      ],
      false
    )
  })

  it('skips automatic application when QQ101 and OP.GG both return empty data', async () => {
    const f = setup()
    f.store.opgg.enabled = false
    f.qqLoader.loadRiftSection.mockImplementation(async (key) =>
      key === 'positions' ? { positions: [{ position: 'MIDDLE', share: 1 }] } : {}
    )
    f.select(1)
    f.openWindow()
    await vi.waitFor(() =>
      expect(f.game.automation).toMatchObject({ status: 'skipped', reason: 'empty' })
    )
    expect(f.perks.putPage).not.toHaveBeenCalled()
    expect(f.writeItemSetsToDisk).not.toHaveBeenCalled()
    expect(f.champSelectApi.setSummonerSpells).not.toHaveBeenCalled()
  })

  it('uses AramHex core builds only after QQ101 and OP.GG both return no Mayhem items', async () => {
    const loadCoreBuilds = vi.fn(async () => ({
      version: { patch: '16.21', snapshotAt: '2026-12-13', sequence: 1 },
      builds: [
        { games: 100, wins: 60, winRate: 0.6, itemIds: [1001, 1002, 1003] },
        { games: 100, wins: 55, winRate: 0.55, itemIds: [2001, 2002, 2003] }
      ]
    }))
    const f = setup({
      aramhex: (input) =>
        useAramhexCurrentGame(input, {
          loadCoreBuilds
        } as Pick<AramhexDataSource, 'loadCoreBuilds'>)
    })
    f.client.gameflow.session!.gameData.queue.gameMode = 'KIWI'
    f.client.gameflow.session!.map = {
      properties: { suppressRunesMasteriesPerks: true }
    } as GameflowSession['map']
    f.qqLoader.loadMayhemDetails.mockResolvedValue({
      starting: [],
      boots: [],
      items: [],
      builds: [],
      core: []
    })
    const aram = await f.api.getAramChampion()
    f.api.getAramChampion.mockResolvedValue({
      data: {
        data: {
          ...aram.data.data,
          summoner_spells: [],
          core_items: [],
          runes: [],
          starter_items: [],
          last_items: [],
          boots: [],
          skill_masteries: []
        }
      }
    })

    f.select(1, true, '')
    f.openWindow()

    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(loadCoreBuilds).toHaveBeenCalledOnce()
    expect(f.perks.getPerkInventory).not.toHaveBeenCalled()
    expect(f.champSelectApi.getMySelections).not.toHaveBeenCalled()
    expect(f.writeItemSetsToDisk).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          uid: 'akari1-auto',
          associatedChampions: [1],
          blocks: [
            expect.objectContaining({
              items: [
                { id: '1001', count: 1 },
                { id: '1002', count: 1 },
                { id: '1003', count: 1 }
              ]
            }),
            expect.objectContaining({
              items: [
                { id: '2001', count: 1 },
                { id: '2002', count: 1 },
                { id: '2003', count: 1 }
              ]
            })
          ]
        })
      ],
      false
    )
  })

  it('invalidates an in-flight automatic write when permission is revoked and lets manual application take priority', async () => {
    const f = setup()
    const inventory = deferred<{ data: { canAddCustomPage: boolean } }>()
    f.perks.getPerkInventory.mockReturnValueOnce(inventory.promise)
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.perks.getPerkInventory).toHaveBeenCalledOnce())
    f.automation.canAutoApplyRunes = false
    await nextTick()
    inventory.resolve({ data: { canAddCustomPage: true } })
    await vi.waitFor(() =>
      expect(f.game.automation).toEqual({ status: 'inactive', reason: 'disabled' })
    )
    expect(f.perks.postPerkPage).not.toHaveBeenCalled()
    await f.runes.setRunes(
      {
        primaryStyleId: 8000,
        subStyleId: 8100,
        selectedPerkIds: [...rune.primaryRuneIds, ...rune.secondaryRuneIds, ...rune.statShardIds]
      },
      'Manual'
    )
    f.automation.canAutoApplyRunes = true
    await nextTick()
    expect(f.game.automation).toMatchObject({ status: 'skipped', reason: 'manual' })
    expect(f.perks.putPage).toHaveBeenCalledOnce()
  })

  it('starts a fresh write if permission is revoked and restored during a pending read', async () => {
    const f = setup()
    const inventory = deferred<{ data: { canAddCustomPage: boolean } }>()
    f.perks.getPerkInventory.mockReturnValueOnce(inventory.promise)

    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.perks.getPerkInventory).toHaveBeenCalledOnce())

    f.automation.canAutoApplyRunes = false
    await nextTick()
    f.automation.canAutoApplyRunes = true
    await nextTick()

    inventory.resolve({ data: { canAddCustomPage: true } })
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))

    expect(f.perks.getPerkInventory).toHaveBeenCalledTimes(2)
    expect(f.perks.putPage).toHaveBeenCalledOnce()
  })

  it('reloads new defaults without changing ordinary pages or applying twice', async () => {
    const f = setup()
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    const id = f.opgg.currentGamePageId!
    await f.opgg.open(1, id)
    const ordinary = f.opggState.snapshot.activePage!
    f.store.settings.automation = {
      ...f.store.settings.automation,
      opgg: { region: 'kr', tier: 'gold_plus' }
    }
    await vi.waitFor(() =>
      expect(f.opgg.currentGamePage?.query).toMatchObject({ region: 'kr', tier: 'gold_plus' })
    )
    expect(f.opgg.currentGamePageId).toBe(id)
    expect(f.opggState.snapshot.pages[ordinary].query.region).toBe('global')
    expect(f.perks.putPage).toHaveBeenCalledOnce()
  })
  it('rejects stale writes after a rapid champion and preference change', async () => {
    const f = setup()
    const inventory = deferred<{ data: { canAddCustomPage: boolean } }>()
    f.perks.getPerkInventory.mockReturnValueOnce(inventory.promise)
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.perks.getPerkInventory).toHaveBeenCalledOnce())
    f.select(2)
    f.store.settings.automation = {
      ...f.store.settings.automation,
      opgg: { region: 'kr', tier: 'gold_plus' }
    }
    await vi.waitFor(() =>
      expect(f.opgg.currentGamePage).toMatchObject({
        status: 'ready',
        query: { championId: 2, region: 'kr' }
      })
    )
    inventory.resolve({ data: { canAddCustomPage: true } })
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.perks.putPage).toHaveBeenCalledOnce()
    expect(f.perks.putPage.mock.calls[0][0]).toMatchObject({ name: '[appName] 2' })
  })

  it('preserves the selection cycle across disconnects and a missing session', async () => {
    const f = setup()
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    const id = f.opgg.currentGamePageId
    const qqId = f.qq101.currentGamePage!.id
    f.client.connectionState = 'disconnected'
    f.client.gameflow.phase = null
    await nextTick()
    expect(f.game.automation).toEqual({ status: 'waiting', reason: 'disconnected' })
    expect(f.opgg.currentGamePageId).toBe(id)
    f.client.connectionState = 'connected'
    f.client.gameflow.phase = 'ChampSelect'
    f.client.champSelect.session = null
    await nextTick()
    expect(f.opgg.currentGamePageId).toBe(id)
    expect(f.qq101.currentGamePage?.id).toBe(qqId)
    expect(f.game.championId).toBe(1)
    f.select(1)
    await nextTick()
    expect(f.opgg.currentGamePageId).toBe(id)
    expect(f.qq101.currentGamePage?.id).toBe(qqId)
    expect(f.game.automation.status).toBe('applied')
    expect(f.perks.putPage).toHaveBeenCalledOnce()
    f.store.settings.sourcePreferences = {
      ...f.store.settings.sourcePreferences,
      defaultSource: 'qq101'
    }
    await nextTick()
    expect(f.perks.putPage).toHaveBeenCalledOnce()
  })

  it('protects QQ101 managed queries, keeps independent ordinary pages and fixes their order', async () => {
    const f = setup()
    f.select(1, false)
    f.openWindow()
    await vi.waitFor(() => expect(f.qq101.currentGamePage?.view?.mode).toBe('ranked'))
    const managed = f.qq101.currentGamePage!
    await f.qq101.openChampion(1, 'MIDDLE', managed.id)
    const ordinary = f.qq101State.pages.activeId
    expect(ordinary).not.toBe(managed.id)
    f.qq101.reorder([ordinary, managed.id])
    await f.qq101.updateHero(managed.id, { mode: 'aram_mayhem' })
    await f.qq101.changeHeroMode(managed.id, 'aram_mayhem')
    f.qq101.close(managed.id)
    expect(f.qq101.currentGamePage?.query).toEqual(managed.query)
    expect(f.qq101State.pages.items[0].id).toBe(managed.id)
    f.select(2, false)
    await nextTick()
    expect(f.qq101State.pages.activeId).toBe(ordinary)
    expect(f.qq101State.pages.items.find((page) => page.id === ordinary)).toMatchObject({
      championId: 1
    })
  })

  it.each(['None', 'PreEndOfGame'] as const)('clears only managed pages at %s', async (phase) => {
    const f = setup()
    f.select(1, false)
    f.openWindow()
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.status).toBe('ready'))
    const managed = f.opgg.currentGamePageId!
    await f.opgg.open(1, managed)
    const ordinary = f.opggState.snapshot.activePage!
    f.client.gameflow.phase = phase
    await nextTick()
    expect(f.game.automation).toEqual({ status: 'inactive', reason: 'no-target' })
    expect(f.opggState.snapshot.openedPages).toEqual([ordinary])
    expect(f.qq101.currentGamePage).toBeNull()
  })

  it('reconstructs an in-game page for browsing and cancels work on disposal', async () => {
    const f = setup()
    f.client.gameflow.phase = 'InProgress'
    f.client.summoner.me = { puuid: 'self' } as typeof f.client.summoner.me
    f.client.gameflow.session!.gameData.playerChampionSelections = [
      { puuid: 'self', championId: 1 }
    ] as GameflowSession['gameData']['playerChampionSelections']
    f.client.gameflow.session!.gameData.teamOne = [
      { puuid: 'self', selectedPosition: 'middle', championId: 1 }
    ] as GameflowSession['gameData']['teamOne']
    f.openWindow()
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.status).toBe('ready'))
    expect(f.game.automation).toMatchObject({ status: 'inactive', reason: 'in-game' })
    expect(f.perks.putPage).not.toHaveBeenCalled()
    f.client.gameflow.phase = 'ChampSelect'
    const inventory = deferred<{ data: { canAddCustomPage: boolean } }>()
    f.perks.getPerkInventory.mockReturnValueOnce(inventory.promise)
    f.select(1)
    await vi.waitFor(() => expect(f.perks.getPerkInventory).toHaveBeenCalledOnce())
    f.closeWindow()
    inventory.resolve({ data: { canAddCustomPage: true } })
    f.select(2)
    await nextTick()

    expect(f.opgg.currentGamePage).toBeNull()
    expect(f.qq101.currentGamePage).toBeNull()
    expect(f.game.loadouts).toEqual({})
    expect(f.perks.putPage).not.toHaveBeenCalled()
  })

  it('follows the in-game hero and lane as the client fills in its first snapshots', async () => {
    const f = setup()
    f.client.gameflow.phase = 'InProgress'
    f.client.summoner.me = { puuid: 'self' } as typeof f.client.summoner.me
    const session = f.client.gameflow.session!
    const snapshot = (championId: number, selectedPosition: string) => {
      f.client.gameflow.session = {
        ...session,
        gameData: {
          ...session.gameData,
          teamOne: [
            { puuid: 'self', championId, selectedPosition }
          ] as GameflowSession['gameData']['teamOne']
        }
      }
    }

    snapshot(0, '')
    f.openWindow()
    expect(f.opgg.currentGamePage).toBeNull()
    snapshot(2, '')
    await nextTick()
    const opggId = f.opgg.currentGamePageId
    const qqId = f.qq101.currentGamePage?.id
    expect(f.opgg.currentGamePage?.currentGame?.unavailableReason).toBe('missing-position')

    snapshot(2, 'middle')
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.status).toBe('ready'))
    expect(f.qq101.currentGamePage?.query).toMatchObject({ position: 'MIDDLE' })
    snapshot(0, '')
    await nextTick()
    expect(f.game).toMatchObject({
      championId: 2,
      position: 'middle',
      automation: { status: 'inactive', reason: 'in-game' }
    })
    expect(f.opgg.currentGamePageId).toBe(opggId)
    expect(f.qq101.currentGamePage?.id).toBe(qqId)
    expect(f.perks.putPage).not.toHaveBeenCalled()
  })
  it('treats system assignment without pick actions as determined, but not a pick intent', async () => {
    const f = setup()
    f.select(1, false)
    f.client.champSelect.session!.myTeam[0].championId = 0
    f.client.champSelect.session!.actions = []
    f.openWindow()
    await nextTick()
    expect(f.opgg.currentGamePage).toBeNull()
    expect(f.qq101.currentGamePage).toBeNull()
    expect(f.game.automation).toMatchObject({ status: 'waiting', reason: 'champion' })
    const session = f.client.champSelect.session!
    f.client.champSelect.session = { ...session, myTeam: [{ ...session.myTeam[0], championId: 1 }] }
    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.perks.putPage).toHaveBeenCalledOnce()
  })

  it('gives an unfinished pick precedence even if an earlier action was completed', async () => {
    const f = setup()
    f.select(1)
    const session = f.client.champSelect.session!
    session.actions[0].push({ ...session.actions[0][0], championId: 0, completed: false })
    f.openWindow()
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.status).toBe('ready'))
    expect(f.game.automation).toMatchObject({ status: 'waiting', reason: 'lock' })
    expect(f.perks.putPage).not.toHaveBeenCalled()
  })

  it('allows a programmatic manual application to replace an automatic write', async () => {
    const f = setup()
    const inventory = deferred<{ data: { canAddCustomPage: boolean } }>()
    f.perks.getPerkInventory.mockReturnValueOnce(inventory.promise)
    f.select(1)
    f.openWindow()
    await vi.waitFor(() => expect(f.perks.getPerkInventory).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(f.game.loadouts.qq101?.runes.status).toBe('ready'))
    const manual = f.qqSource.applyRunes(f.qq101.currentGamePage!.id, 0)
    await nextTick()
    expect(f.perks.getPerkInventory).toHaveBeenCalledOnce()
    expect(f.perks.postPerkPage).not.toHaveBeenCalled()
    inventory.resolve({ data: { canAddCustomPage: true } })
    await manual
    expect(f.game.automation).toMatchObject({ status: 'skipped', reason: 'manual' })
    expect(f.perks.putPage).toHaveBeenCalledOnce()
    expect(f.perks.putPage.mock.calls[0][0]).toMatchObject({ name: '[appName] 1' })
  })

  it('finishes an issued rune write before its latest replacement and allows spells meanwhile', async () => {
    const f = setup()
    const issued = deferred<void>()
    f.perks.putPage.mockReturnValueOnce(issued.promise)
    const config = {
      primaryStyleId: 8000,
      subStyleId: 8100,
      selectedPerkIds: [...rune.primaryRuneIds, ...rune.secondaryRuneIds, ...rune.statShardIds]
    }
    const first = f.runes.setRunes(config, 'First')
    const firstCancelled = expect(first).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(f.perks.putPage).toHaveBeenCalledOnce())

    const skipped = f.runes.setRunes(config, 'Superseded before starting')
    const skippedCancelled = expect(skipped).rejects.toMatchObject({ name: 'AbortError' })
    const latest = f.runes.setRunes(config, 'Latest')
    const spells = f.runes.setSummonerSpells({ spell1Id: 4, spell2Id: 14 })
    expect(f.store.applying).toEqual({ runes: true, spells: true, items: false })
    await spells
    expect(f.store.applying).toEqual({ runes: true, spells: false, items: false })
    expect(f.perks.postPerkPage).toHaveBeenCalledOnce()

    issued.resolve()
    await Promise.all([firstCancelled, skippedCancelled, latest])
    expect(f.perks.putPage.mock.calls).toEqual([
      [expect.objectContaining({ name: 'First' })],
      [expect.objectContaining({ name: 'Latest' })]
    ])
    expect(f.perks.putCurrentPage).toHaveBeenCalledOnce()
    expect(f.store.applying.runes).toBe(false)
  })

  it('keeps the automatic page outside the 20 ordinary OP.GG page limit', async () => {
    const f = setup()
    f.select(1, false)
    f.openWindow()
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.status).toBe('ready'))
    const managed = f.opgg.currentGamePageId!
    for (let championId = 2; championId <= 21; championId++) {
      await f.opgg.open(championId, managed)
    }
    expect(f.opggState.snapshot.openedPages).toHaveLength(21)
    await expect(f.opgg.open(22, managed)).resolves.toBe(false)
    expect(f.opgg.currentGamePageId).toBe(managed)
    f.client.gameflow.phase = 'Lobby'
    await nextTick()
    expect(f.opggState.snapshot.openedPages).toHaveLength(20)
  })

  it('uses only the player champion ID to create and focus managed pages', async () => {
    const f = setup()
    f.select(0, false)
    const session = f.client.champSelect.session!
    session.myTeam[0].championPickIntent = 1
    session.actions[0][0].championId = 1
    f.openWindow()
    await nextTick()
    expect(f.opggState.snapshot.openedPages).toEqual([])
    expect(f.opggState.snapshot.activePage).toBeNull()
    expect(f.qq101State.pages.items).toEqual([])
    expect(f.qq101State.pages.activeId).toBe('rankings')
    f.select(-1, false)
    await nextTick()
    expect(f.opgg.currentGamePageId).toBeNull()
    expect(f.qq101.currentGamePage).toBeNull()
    f.select(1, false)
    f.client.gameData.champions = {}
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.status).toBe('ready'))
    expect(f.opggState.snapshot.openedPages).toEqual([f.opgg.currentGamePageId])
    expect(f.opggState.snapshot.activePage).toBe(f.opgg.currentGamePageId)
    expect(f.qq101State.pages.items.map((page) => page.id)).toEqual([f.qq101.currentGamePage!.id])
    expect(f.qq101State.pages.activeId).toBe(f.qq101.currentGamePage!.id)
  })
  it('ignores bans and closes managed pages only when the player champion ID is cleared', async () => {
    const f = setup()
    f.select(1, false)
    f.openWindow()
    await vi.waitFor(() => expect(f.opgg.currentGamePage?.status).toBe('ready'))
    await vi.waitFor(() => expect(f.qq101.currentGamePage?.view?.mode).toBe('ranked'))
    const opggId = f.opgg.currentGamePageId!
    const qqId = f.qq101.currentGamePage!.id
    await f.opgg.open(2, opggId)
    await f.qq101.openChampion(2, 'MIDDLE', qqId)
    const ordinaryOpgg = f.opggState.snapshot.activePage
    const ordinaryQq = f.qq101State.pages.activeId
    await f.opgg.activate(opggId)
    f.qq101.activate(qqId)
    const session = f.client.champSelect.session!
    f.client.champSelect.disabledChampionIds = new Set([1])
    f.client.champSelect.session = {
      ...session,
      bans: { myTeamBans: [], theirTeamBans: [1], numBans: 1 }
    }
    await nextTick()
    expect(f.opgg.currentGamePageId).toBe(opggId)
    expect(f.qq101.currentGamePage?.id).toBe(qqId)
    expect(f.game.championId).toBe(1)

    f.select(0, false)
    await nextTick()
    expect(f.opgg.currentGamePageId).toBeNull()
    expect(f.qq101.currentGamePage).toBeNull()
    expect(f.opggState.snapshot.activePage).toBe(ordinaryOpgg)
    expect(f.qq101State.pages.activeId).toBe(ordinaryQq)
    f.select(2, false)
    await nextTick()
    expect(f.opgg.currentGamePageId).not.toBe(opggId)
    expect(f.qq101.currentGamePage!.id).not.toBe(qqId)
    expect(f.opggState.snapshot.openedPages).toHaveLength(2)
    expect(f.qq101State.pages.items).toHaveLength(2)
  })

  it('sends celebration chat notices when automatic runes, spells and item sets succeed', async () => {
    const f = setup()
    f.client.chat.conversations.championSelect = {
      id: 'champ-select-chat'
    } as typeof f.client.chat.conversations.championSelect
    f.select(1)
    f.openWindow()

    await vi.waitFor(() => expect(f.chatApi.chatSend).toHaveBeenCalledTimes(3))
    expect(f.chatApi.chatSend).toHaveBeenCalledWith(
      'champ-select-chat',
      'opgg.automation.chat.runesApplied',
      'celebration'
    )
    expect(f.chatApi.chatSend).toHaveBeenCalledWith(
      'champ-select-chat',
      'opgg.automation.chat.spellsApplied',
      'celebration'
    )
    expect(f.chatApi.chatSend).toHaveBeenCalledWith(
      'champ-select-chat',
      'opgg.automation.chat.itemsApplied',
      'celebration'
    )
  })

  it('flushes queued automatic application notices once the champ select chat conversation opens', async () => {
    const f = setup()
    f.select(1)
    f.openWindow()

    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.chatApi.chatSend).not.toHaveBeenCalled()

    f.client.chat.conversations.championSelect = {
      id: 'late-champ-select-chat'
    } as typeof f.client.chat.conversations.championSelect

    await vi.waitFor(() => expect(f.chatApi.chatSend).toHaveBeenCalledTimes(3))
    expect(f.chatApi.chatSend).toHaveBeenCalledWith(
      'late-champ-select-chat',
      'opgg.automation.chat.runesApplied',
      'celebration'
    )
    expect(f.chatApi.chatSend).toHaveBeenCalledWith(
      'late-champ-select-chat',
      'opgg.automation.chat.spellsApplied',
      'celebration'
    )
    expect(f.chatApi.chatSend).toHaveBeenCalledWith(
      'late-champ-select-chat',
      'opgg.automation.chat.itemsApplied',
      'celebration'
    )
  })

  it('drops unsent automatic application notices when the selected champion changes', async () => {
    const f = setup()
    f.select(1)
    f.openWindow()

    await vi.waitFor(() => expect(f.game.automation.status).toBe('applied'))
    expect(f.chatApi.chatSend).not.toHaveBeenCalled()

    f.select(2, false)
    await nextTick()
    f.client.chat.conversations.championSelect = {
      id: 'switched-champ-select-chat'
    } as typeof f.client.chat.conversations.championSelect
    await nextTick()

    expect(f.chatApi.chatSend).not.toHaveBeenCalled()
  })
})
