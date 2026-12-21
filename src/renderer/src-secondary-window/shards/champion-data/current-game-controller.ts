import { useStableComputed } from '@renderer-shared/composables/useStableComputed'
import { i18next } from '@renderer-shared/i18n'
import { useAutoChampConfigStore } from '@renderer-shared/shards/auto-champ-config/store'
import { useChampionDataAutomationStore } from '@renderer-shared/shards/champion-data-automation/store'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { resolveChampionPresetKey } from '@shared/shards/auto-champ-config/preset'
import type { GameflowSession } from '@shared/types/league-client/gameflow'
import { formatError } from '@shared/utils/errors'
import { isAbortError } from '@shared/utils/queue-keeper'
import _ from 'lodash'
import {
  type ComputedRef,
  computed,
  onScopeDispose,
  shallowReactive,
  watch,
  watchEffect
} from 'vue'

import type { ChampionDataRendererContext, LoadoutAutomationState, LoadoutTask } from './context'
import { LoadoutExecutor, type RuneWriteProgress } from './loadout-executor'
import {
  AUTOMATIC_LOADOUT_SOURCE_ORDER,
  type AutomaticLoadoutSourceId,
  type BindCurrentGameSource,
  type CurrentGameInput,
  type RecommendedLoadout,
  loadoutStatus
} from './source-contract'
import { type LoadoutKind, useChampionDataStore } from './store'

const RETAIN_PHASES = new Set(['ChampSelect', 'GameStart', 'InProgress', 'Reconnect'])
const LOADOUT_KINDS = ['runes', 'spells', 'items'] as const

interface SelectionState {
  target: CurrentGameInput
  locked: boolean
}

interface GameState {
  phase: 'paused' | 'ended' | 'champ-select' | 'in-game'
  target: CurrentGameInput | null
}

type Application = LoadoutAutomationState | { task: LoadoutTask; progress?: RuneWriteProgress }

function currentGameMode(session: GameflowSession) {
  const { queue } = session.gameData
  return session.map?.gameMode === 'KIWI' || queue.id === 2400 ? 'KIWI' : queue.gameMode
}

function createWriteState() {
  return shallowReactive({
    applied: false,
    manual: false,
    running: false,
    failure: null as {
      task: LoadoutTask
      message: string | null
      progress: RuneWriteProgress
    } | null
  })
}

function applicationStatus(states: LoadoutAutomationState[]): LoadoutAutomationState {
  return (
    states.find((state) => state.status === 'applying') ??
    states.find((state) => state.status === 'error' && state.reason === 'apply') ??
    states.find((state) => state.status === 'error') ??
    states.find(
      (state) =>
        state.status === 'skipped' && (state.reason === 'manual' || state.reason === 'preset')
    ) ??
    states.find((state) => state.status === 'waiting') ??
    states.find((state) => state.status === 'applied') ??
    states[0]
  )
}

export type CurrentGameState = ReturnType<typeof createCurrentGameState>

export function createCurrentGameState() {
  const loadouts = shallowReactive<Partial<Record<AutomaticLoadoutSourceId, RecommendedLoadout>>>(
    {}
  )

  const game = shallowReactive({
    loadouts,
    target: null as CurrentGameInput | null,
    cycle: 0,
    writes: { runes: createWriteState(), spells: createWriteState(), items: createWriteState() },

    markManual(kind: LoadoutKind) {
      if (game.active) {
        game.writes[kind].manual = true
      }
    },

    get active(): boolean {
      return this.target !== null
    },

    get championId(): number {
      return this.target?.championId ?? 0
    },

    get position(): string {
      return this.target?.assignedPosition ?? ''
    },

    get mayhemRunesDisabled(): boolean | undefined {
      const { gameflow } = useLeagueClientStore()
      // A partial gameflow snapshot has not confirmed the map's rune policy yet.
      return (
        this.target?.gameMode === 'KIWI' &&
        gameflow.phase === 'ChampSelect' &&
        gameflow.session?.map?.properties?.suppressRunesMasteriesPerks
      )
    },

    automation: { status: 'inactive', reason: 'no-target' } as LoadoutAutomationState
  })

  return game
}

export class CurrentGameController {
  private _pendingChatMessages: { cycle: number; message: string }[] = []
  private _flushingChat = false

  constructor(
    private readonly _context: ChampionDataRendererContext,
    private readonly _game: CurrentGameState,
    private readonly _sources: Record<AutomaticLoadoutSourceId, BindCurrentGameSource>,
    private readonly _executor: LoadoutExecutor
  ) {}

  setup() {
    const client = useLeagueClientStore()

    // A missing snapshot retains the last input. An explicit end or empty pick clears it.
    const selection = computed(() =>
      client.gameflow.phase === 'ChampSelect' ? this._selection() : null
    )

    const game = computed(() => this._readGame(selection.value?.target ?? null))

    watch(game, (state) => this._syncGame(state), { immediate: true })

    const input = computed(() => {
      const { target } = this._game
      return target && target.championId > 0 ? target : null
    })

    for (const id of AUTOMATIC_LOADOUT_SOURCE_ORDER) {
      this._bindSource(id, input)
    }

    const locked = computed(() => {
      const pick = selection.value
      const target = this._game.target
      if (!pick?.locked || !target) {
        return false
      }

      return (
        pick.target.championId === target.championId &&
        pick.target.assignedPosition === target.assignedPosition &&
        pick.target.gameMode === target.gameMode &&
        pick.target.queueId === target.queueId
      )
    })

    const applications = LOADOUT_KINDS.map((kind) => this._watchApplication(kind, locked))
    watchEffect(() => {
      this._game.automation = applicationStatus(
        applications.map((application) => application.value)
      )
    })

    watch(
      () => [client.gameflow.phase, client.chat.conversations.championSelect?.id] as const,
      ([phase, conversationId]) => {
        if (phase === 'ChampSelect' && conversationId) {
          void this._flushChatMessages()
        }
      },
      { immediate: true }
    )

    onScopeDispose(() => {
      this._endGame()
      for (const id of AUTOMATIC_LOADOUT_SOURCE_ORDER) {
        delete this._game.loadouts[id]
      }
    })
  }

  private _watchApplication(kind: LoadoutKind, locked: ComputedRef<boolean>) {
    const store = useChampionDataStore()
    const write = this._game.writes[kind]
    const decision = useStableComputed(() => this._decide(kind, locked.value), { flush: 'sync' })

    const application = computed<Application>(() => {
      const next = decision.value
      if (!('kind' in next)) {
        return next
      }

      if (write.running || store.applying[kind]) {
        return { status: 'applying' }
      }

      const failure = write.failure
      if (failure && _.isEqual(next, failure.task)) {
        if (failure.message !== null) {
          return { status: 'error', reason: 'apply', message: failure.message }
        }

        return { task: next, progress: failure.progress }
      }

      return { task: next }
    })

    watch(
      application,
      (next) => {
        if (!('task' in next)) {
          return
        }

        const { task, progress } = next
        const isCurrent = () => this._game.cycle === task.cycle && decision.value === task
        void this._apply(task, isCurrent, progress)
      },
      { immediate: true }
    )

    return computed<LoadoutAutomationState>(() => {
      const next = application.value
      return 'task' in next ? { status: 'applying' } : next
    })
  }

  private _bindSource(id: AutomaticLoadoutSourceId, input: ComputedRef<CurrentGameInput | null>) {
    const { loadouts } = this._game

    const failed = (error: unknown) => {
      const message = formatError(error)
      this._context.logger.warn(`Champion Data source ${id} failed`, message)
      return loadoutStatus('load-error', message)
    }

    try {
      const read = this._sources[id](input)

      watchEffect(
        () => {
          try {
            loadouts[id] = read()
          } catch (error) {
            loadouts[id] = failed(error)
          }
        },
        { flush: 'sync' }
      )
    } catch (error) {
      loadouts[id] = failed(error)
    }
  }

  retryApplication() {
    for (const write of Object.values(this._game.writes)) {
      if (write.failure) {
        write.failure = { ...write.failure, message: null }
      }
    }
  }

  private _selection(): SelectionState | null {
    const client = useLeagueClientStore()
    const session = client.champSelect.session
    const gameflow = client.gameflow.session
    if (!session || !gameflow?.gameData.queue || session.isSpectating) {
      return null
    }

    const { queue } = gameflow.gameData
    const self = (session.myTeam ?? []).find(
      (player) => player.cellId === session.localPlayerCellId
    )
    if (!self) {
      return null
    }

    const picks = (session.actions ?? [])
      .flat()
      .filter((action) => action.actorCellId === self.cellId && action.type === 'pick')

    // Match the client's pickAction/isDonePicking: unfinished actions take precedence,
    // and an assigned champion with no pick action is already determined by the system.
    const pick =
      picks.find((action) => !action.completed) ?? picks.find((action) => action.completed)

    return {
      target: {
        championId: self.championId,
        assignedPosition: self.assignedPosition?.toLowerCase() ?? '',
        gameMode: currentGameMode(gameflow),
        queueType: queue.type,
        queueId: queue.id
      },
      locked: Array.isArray(session.actions) && (pick ? pick.completed : self.championId > 0)
    }
  }

  private _readGame(selection: CurrentGameInput | null): GameState {
    const client = useLeagueClientStore()
    const phase = client.gameflow.phase
    if (!client.isConnected || !phase) {
      return { phase: 'paused', target: null }
    }

    // Only phases delimit the lifecycle: gameflow can retain the previous game's ID
    // until the current champion selection is about to enter GameStart.
    if (!RETAIN_PHASES.has(phase)) {
      return { phase: 'ended', target: null }
    }

    if (phase === 'ChampSelect') {
      return { phase: 'champ-select', target: selection }
    }

    return { phase: 'in-game', target: this._inGameTarget() }
  }

  private _inGameTarget(): CurrentGameInput | null {
    const client = useLeagueClientStore()
    const session = client.gameflow.session
    const puuid = client.summoner.me?.puuid
    if (!session?.gameData.queue || !puuid) {
      return null
    }

    const game = session.gameData
    const isSelf = (player: { puuid: string }) => player.puuid === puuid

    const self = game.teamOne?.find(isSelf) ?? game.teamTwo?.find(isSelf)
    const selection = game.playerChampionSelections?.find(isSelf)
    const championId =
      selection && selection.championId > 0 ? selection.championId : (self?.championId ?? 0)
    if (championId <= 0) {
      return null
    }

    return {
      championId,
      assignedPosition:
        self?.selectedPosition?.toLowerCase() ||
        (this._game.championId === championId ? this._game.position : ''),
      gameMode: currentGameMode(session),
      queueType: game.queue.type,
      queueId: game.queue.id
    }
  }

  private _syncGame(game: GameState) {
    if (game.phase === 'paused') {
      return
    }

    if (game.phase === 'ended') {
      this._endGame()
      return
    }

    const { target } = game
    if (!target || _.isEqual(target, this._game.target)) {
      return
    }

    const key = (value: CurrentGameInput | null) =>
      value && `${value.championId}:${value.assignedPosition}:${value.gameMode}:${value.queueId}`

    if (key(target) !== key(this._game.target)) {
      this._resetWrites()
    }

    this._game.target = target
  }

  private _resetWrites() {
    this._game.cycle++
    this._pendingChatMessages = []
    for (const write of Object.values(this._game.writes)) {
      write.applied = false
      write.manual = false
      write.failure = null
    }
  }

  private _endGame() {
    this._resetWrites()
    this._game.target = null
    this._game.automation = { status: 'inactive', reason: 'no-target' }
  }

  private _decide(kind: LoadoutKind, locked: boolean): LoadoutAutomationState | LoadoutTask {
    const target = this._game.target
    if (!target) {
      return { status: 'inactive', reason: 'no-target' }
    }

    const store = useChampionDataStore()
    const client = useLeagueClientStore()
    if (!client.isConnected) {
      return { status: 'waiting', reason: 'disconnected' }
    }

    if (client.gameflow.phase !== 'ChampSelect') {
      return { status: 'inactive', reason: 'in-game' }
    }

    if (target.championId <= 0) {
      return { status: 'waiting', reason: 'champion' }
    }

    if (!useChampionDataAutomationStore().canAutoApplyRunes) {
      return { status: 'inactive', reason: 'disabled' }
    }

    const write = this._game.writes[kind]
    if (write.manual) {
      return { status: 'skipped', reason: 'manual' }
    }

    if (write.applied) {
      return { status: 'applied' }
    }

    const presetStore = useAutoChampConfigStore()
    if (!presetStore.isReady) {
      return { status: 'waiting', reason: 'presets' }
    }

    const presets = presetStore.settings
    if (presets.enabled && kind !== 'items') {
      const saved = (kind === 'runes' ? presets.runesV2 : presets.summonerSpells)[target.championId]
      const presetKey = resolveChampionPresetKey(
        saved,
        target.gameMode,
        target.queueType,
        target.assignedPosition
      )
      if (presetKey && saved?.[presetKey]) {
        return { status: 'skipped', reason: 'preset' }
      }
    }

    if (kind === 'runes') {
      const disabled = this._game.mayhemRunesDisabled
      if (disabled) {
        return { status: 'skipped', reason: 'unsupported-mode' }
      }

      if (disabled === undefined && store.sourceStates.opgg.canRequest) {
        return { status: 'waiting', reason: 'refresh' }
      }
    }

    let pending: 'idle' | 'loading' | null = null
    let failure: { message?: string } | null = null
    let ready: {
      source: AutomaticLoadoutSourceId
      loadout: RecommendedLoadout
    } | null = null
    let unavailable = false
    let unsupportedMode = false
    let missingPosition = false
    let empty = false

    // Automatic application follows the global source priority independently
    // of which tab the user last viewed. AramHex is the final equipment fallback
    // for Mayhem and has no rune, spell, or non-Mayhem recommendations.
    for (const source of AUTOMATIC_LOADOUT_SOURCE_ORDER) {
      if (source !== 'aramhex' && !store.sourceStates[source].canRequest) {
        unavailable = true
        continue
      }

      const loadout = this._game.loadouts[source]
      if (!loadout) {
        unavailable = true
        continue
      }

      const recommendation =
        kind === 'runes'
          ? { kind, ...loadout.runes }
          : kind === 'spells'
            ? { kind, ...loadout.summonerSpells }
            : { kind, ...loadout.itemSet }

      switch (recommendation.status) {
        case 'ready':
          ready = { source, loadout }
          break
        case 'idle':
        case 'loading':
          pending = recommendation.status
          break
        case 'load-error':
          failure ??= { message: recommendation.error }
          continue
        case 'missing-position':
          missingPosition = true
          continue
        case 'unsupported-mode':
          if (source !== 'aramhex') {
            unsupportedMode = true
          }
          continue
        case 'empty':
          empty = true
          continue
        case 'source-unavailable':
          unavailable = true
          continue
      }

      break
    }

    if (!ready && !pending && !failure) {
      if (missingPosition) {
        return { status: 'skipped', reason: 'missing-position' }
      }

      if (!empty && unsupportedMode) {
        return { status: 'skipped', reason: 'unsupported-mode' }
      }

      if (!empty && unavailable) {
        return { status: 'skipped', reason: 'source-unavailable' }
      }
    }

    if (!locked) {
      return { status: 'waiting', reason: 'lock' }
    }

    if (ready) {
      const { source, loadout } = ready
      if (kind === 'runes' && loadout.runes.status === 'ready') {
        return {
          cycle: this._game.cycle,
          source,
          queryKey: loadout.queryKey,
          kind,
          value: loadout.runes.value
        }
      }

      if (kind === 'spells' && loadout.summonerSpells.status === 'ready') {
        return {
          cycle: this._game.cycle,
          source,
          queryKey: loadout.queryKey,
          kind,
          value: loadout.summonerSpells.value
        }
      }

      if (kind === 'items' && loadout.itemSet.status === 'ready') {
        return {
          cycle: this._game.cycle,
          source,
          queryKey: loadout.queryKey,
          kind,
          value: loadout.itemSet.value
        }
      }
    }

    if (pending === 'idle') {
      return { status: 'waiting', reason: 'refresh' }
    }

    if (pending === 'loading') {
      return { status: 'waiting', reason: 'recommendation' }
    }

    if (failure) {
      return { status: 'error', reason: 'load', message: failure.message }
    }

    if (empty) {
      return { status: 'skipped', reason: 'empty' }
    }

    return {
      status: 'skipped',
      reason: unsupportedMode
        ? 'unsupported-mode'
        : missingPosition
          ? 'missing-position'
          : 'source-unavailable'
    }
  }

  private async _apply(
    task: LoadoutTask,
    isCurrent: () => boolean,
    progress: RuneWriteProgress = {}
  ) {
    const client = useLeagueClientStore()
    const championId = this._game.championId
    const write = this._game.writes[task.kind]
    write.running = true
    write.failure = null

    try {
      const source = i18next.t(`opgg.automation.chat.sources.${task.source}`, { ns: 'renderer' })
      let chatMessage: string

      if (task.kind === 'runes') {
        const name = `[${i18next.t('appName', { ns: 'common' })}] ${client.gameData.championName(championId)}`
        await this._executor.setRunes(task.value, name, progress, isCurrent)
        chatMessage = i18next.t('opgg.automation.chat.runesApplied', {
          ns: 'renderer',
          source,
          name
        })
      } else if (task.kind === 'spells') {
        const spells = await this._executor.setSummonerSpells(task.value, isCurrent)
        const summonerSpells = client.gameData.summonerSpells
        chatMessage = i18next.t('opgg.automation.chat.spellsApplied', {
          ns: 'renderer',
          source,
          spell1: summonerSpells[spells.spell1Id]?.name ?? spells.spell1Id,
          spell2: summonerSpells[spells.spell2Id]?.name ?? spells.spell2Id
        })
      } else {
        await this._executor.setItemSet(task.value, { championId, isCurrent })
        chatMessage = i18next.t('opgg.automation.chat.itemsApplied', {
          ns: 'renderer',
          source,
          name: task.value.title
        })
      }

      if (task.cycle === this._game.cycle) {
        write.applied = true
        this._enqueueChatMessage(task.cycle, chatMessage)
      }
    } catch (error) {
      if (!isAbortError(error) && isCurrent()) {
        const message = formatError(error)
        write.failure = { task, message, progress }
        this._context.logger.warn(`Automatic ${task.kind} application failed`, message)
      }
    } finally {
      write.running = false
    }
  }

  private _enqueueChatMessage(cycle: number, message: string) {
    this._pendingChatMessages.push({ cycle, message })
    void this._flushChatMessages()
  }

  private async _flushChatMessages() {
    if (this._flushingChat) {
      return
    }

    this._flushingChat = true
    try {
      const client = useLeagueClientStore()
      while (this._pendingChatMessages.length) {
        if (client.gameflow.phase !== 'ChampSelect' || !client.chat.conversations.championSelect) {
          break
        }

        const next = this._pendingChatMessages.shift()!
        if (next.cycle !== this._game.cycle) {
          continue
        }

        await this._executor.sendChat(next.message)
      }
    } finally {
      this._flushingChat = false
    }
  }
}
