import { MAYHEM_SHOP_TABS, type MayhemShopBounds } from '@shared/shards/window-manager'
import { app, screen } from 'electron'
import { compareShallow, runInAction } from 'mobx'
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { z } from 'zod'

import { BaseAkariWindow } from '../base-akari-window'
import type { WindowManagerMainContext } from '../context'
import { MayhemWindowSettings, MayhemWindowState } from './state'

const observation = z.union([
  z.object({
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number(),
    ocr: z.boolean()
  }),
  z.object({ titles: z.array(z.string().nullable()).min(3).max(4) }),
  z.object({ clicked: z.number().int().min(-1).max(3) }),
  z.object({ shopOpen: z.boolean() }),
  z.object({ owned: z.array(z.number().int().positive()).max(8) })
])

const shopBounds = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().positive().max(700),
  height: z.number().positive(),
  dragging: z.boolean()
})

export class AkariMayhemWindow extends BaseAkariWindow<MayhemWindowState, MayhemWindowSettings> {
  private _helper: ChildProcessWithoutNullStreams | null = null
  private _poll: NodeJS.Timeout | null = null
  private _area: Electron.Rectangle | null = null
  private _expanded = false
  private _height = 40
  private _shop: MayhemShopBounds | null = null
  private _lastSelection: { gameId: number; championId: number } | null = null

  constructor(context: WindowManagerMainContext) {
    const settings = new MayhemWindowSettings()
    super(context, 'mayhem-window', new MayhemWindowState(), settings, {
      baseWidth: 360,
      baseHeight: 40,
      minWidth: 100,
      minHeight: 32,
      htmlEntry: 'mayhem-window.html',
      settingSchema: {
        enabled: { default: settings.enabled, schema: z.boolean() },
        band: { default: settings.band, schema: z.enum(['all', 'casual', 'mid', 'high']) },
        shop: {
          default: settings.shop,
          schema: z
            .object({
              tabs: z.array(z.enum(MAYHEM_SHOP_TABS)).max(4),
              defaultTab: z.enum(MAYHEM_SHOP_TABS)
            })
            .refine(
              ({ tabs, defaultTab }) =>
                !tabs.length || (tabs.includes(defaultTab) && new Set(tabs).size === tabs.length)
            )
        },
        shopPosition: {
          default: settings.shopPosition,
          schema: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })
        }
      },
      browserWindowOptions: {
        show: false,
        focusable: false,
        skipTaskbar: true,
        frame: false,
        resizable: false,
        transparent: true,
        alwaysOnTop: true,
        hasShadow: false,
        roundedCorners: false,
        backgroundColor: '#00000000'
      }
    })
  }

  protected override getSettingPropKeys() {
    return ['enabled', 'band', 'shop', 'shopPosition'] as const
  }

  protected override getStatePropKeys() {
    return [
      'championId',
      'hovered',
      'titles',
      'clicked',
      'ocrAvailable',
      'shopOpen',
      'owned'
    ] as const
  }

  override async onInit() {
    await super.onInit()
    if (process.platform !== 'win32') return

    this._ipc.onCall(
      this._namespace,
      'layout',
      (event, expanded: boolean, height: number, shop: unknown) => {
        if (event.sender !== this._window?.webContents || !Number.isFinite(height)) return
        this._expanded = expanded === true
        this._height = Math.max(36, Math.min(620, Math.ceil(height)))
        this._shop = shopBounds.safeParse(shop).data ?? null
        this._position()
      }
    )

    const data = this._leagueClient.data
    this._mobxUtils.reaction(
      () =>
        [
          data.champSelect.session?.gameId,
          data.champSelect.currentChampion,
          data.champSelect.session?.isSpectating
        ] as const,
      ([gameId, championId, spectating]) => {
        if (gameId && championId && !spectating) this._lastSelection = { gameId, championId }
      },
      { fireImmediately: true, equals: compareShallow }
    )

    this._mobxUtils.reaction(
      () => {
        const { session, phase } = data.gameflow
        if (
          !this.settings.enabled ||
          !this._windowManager.state.isManagerFinishedInit ||
          !this._leagueClient.state.isConnected ||
          phase !== 'InProgress' ||
          !session ||
          (session.gameData.queue.gameMode !== 'KIWI' &&
            session.map?.gameMode !== 'KIWI' &&
            session.gameData.queue.id !== 2400)
        )
          return null

        const { gameId, teamOne, teamTwo, playerChampionSelections } = session.gameData
        const puuid = data.summoner.me?.puuid
        const member =
          puuid &&
          [...(playerChampionSelections ?? []), ...(teamOne ?? []), ...(teamTwo ?? [])].find(
            (player) => player.puuid === puuid && player.championId > 0
          )
        const championId =
          (member && member.championId) ||
          (this._lastSelection?.gameId === gameId ? this._lastSelection.championId : 0)
        return championId ? { gameId, championId } : null
      },
      (match) => {
        this._stop()
        if (!match) return
        runInAction(() => {
          this.state.championId = match.championId
        })
        this.createWindow()
        this._window?.setAlwaysOnTop(true, 'screen-saver', 1)
        this._window?.setIgnoreMouseEvents(true)
        this._startRecognition()
        this._poll = setInterval(() => this._position(), 100)
      },
      { fireImmediately: true, equals: compareShallow }
    )
  }

  private _startRecognition() {
    if (process.platform !== 'win32') return
    const executable = app.isPackaged
      ? path.join(process.resourcesPath, 'MayhemOcr.exe')
      : path.join(app.getAppPath(), 'native/mayhem/build/MayhemOcr.exe')
    const helper = spawn(executable, [], { windowsHide: true })
    this._helper = helper
    helper.stdin.on('error', () => {
      /* The helper may exit while local icons are loading. */
    })
    void this._loadIcons(helper)
    const lines = createInterface({ input: helper.stdout })
    lines.on('line', (line) => {
      if (helper !== this._helper) return
      try {
        const message = observation.parse(JSON.parse(line))
        runInAction(() => {
          if ('titles' in message) {
            this.state.titles = message.titles.map((text) => text ?? '')
          } else if ('clicked' in message) {
            this.state.clicked = message.clicked
          } else if ('shopOpen' in message) {
            this.state.shopOpen = message.shopOpen
          } else if ('owned' in message) {
            this.state.owned = message.owned
          } else {
            this.state.ocrAvailable = message.ocr
            this.state.clicked = -1
            this.state.titles = []
            this.state.shopOpen = false
            this._area = message.width ? screen.screenToDipRect(null, message) : null
            if (!this._area) {
              this.hide()
            }
          }
        })
      } catch {
        this._logger.warn('Invalid Mayhem OCR response')
      }
    })
    helper.on('error', (error) => this._logger.warn('Mayhem OCR failed to start', error))
    helper.once('close', () => {
      lines.close()
      if (this._helper !== helper) return
      this._helper = null
      this._area = null
      this.hide()
      this._logger.warn('Mayhem OCR stopped unexpectedly')
    })
  }

  // Only local client icons are sent to the matcher. It returns stable HUD IDs, never pixels.
  private async _loadIcons(helper: ChildProcessWithoutNullStreams) {
    const icons = Object.values(this._leagueClient.data.gameData.augments).filter(
      (entry) =>
        entry.id >= 1000 && entry.augmentSmallIconPath?.startsWith('/lol-game-data/assets/')
    )
    for (let offset = 0; offset < icons.length && this._helper === helper; offset += 4) {
      await Promise.allSettled(
        icons.slice(offset, offset + 4).map(async (icon) => {
          const { data } = await this._leagueClient.http.get<Buffer>(icon.augmentSmallIconPath, {
            responseType: 'arraybuffer',
            maxContentLength: 128 * 1024
          })
          if (this._helper === helper && helper.stdin.writable) {
            helper.stdin.write(`${icon.id} ${data.toString('base64')}\n`)
          }
        })
      )
    }
  }

  private _position() {
    const area = this._area
    const overlay = this._window
    if (!overlay || !area || !this.state.ready) return

    const right = area.x + area.width
    const cursor = screen.getCursorScreenPoint()
    const hovered =
      cursor.x >= right - 174 && cursor.x <= right && cursor.y >= area.y && cursor.y <= area.y + 60
    if (this.state.hovered !== hovered)
      runInAction(() => {
        this.state.hovered = hovered
      })

    const height = Math.min(this._height, area.height - 12)
    const top = area.y + 6
    if (!compareShallow(overlay.getBounds(), area)) overlay.setBounds(area)
    const overDetails =
      this._expanded &&
      cursor.x >= right - 382 &&
      cursor.x < right - 6 &&
      cursor.y >= top &&
      cursor.y < top + height
    const overButton =
      hovered &&
      cursor.y >= top &&
      cursor.y < top + 30 &&
      cursor.x >= right - 132 &&
      cursor.x < right - 6
    const shop = this.state.shopOpen && this._shop
    const overShop =
      shop &&
      (shop.dragging ||
        (cursor.x >= area.x + shop.x &&
          cursor.x < area.x + shop.x + shop.width &&
          cursor.y >= area.y + shop.y &&
          cursor.y < area.y + shop.y + shop.height))
    overlay.setIgnoreMouseEvents(!(overButton || overDetails || overShop))
    if (!this.state.show) this.show(true)
  }

  private _stop() {
    if (this._poll) clearInterval(this._poll)
    this._poll = null
    this._helper?.kill()
    this._helper = null
    this._area = null
    this._shop = null
    this._expanded = false
    this._height = 40
    this.close(true)
    runInAction(() => {
      this.state.championId = 0
      this.state.hovered = false
      this.state.titles = []
      this.state.shopOpen = false
      this.state.owned = []
      this.state.clicked = -1
    })
  }

  override async onDispose() {
    this._stop()
    await super.onDispose()
  }
}
