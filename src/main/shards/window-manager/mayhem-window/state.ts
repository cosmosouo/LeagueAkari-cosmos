import type { AramhexBand } from '@shared/data-sources/aramhex'
import { MAYHEM_SHOP_TABS, type MayhemShopSettings } from '@shared/shards/window-manager'
import { makeAutoObservable, observableRef } from 'mobx'

export class MayhemWindowSettings {
  pinned = true
  opacity = 1
  enabled = true
  band: AramhexBand | 'all' = 'all'
  shop: MayhemShopSettings = { tabs: [...MAYHEM_SHOP_TABS], defaultTab: 'items' }
  shopPosition = { x: 0.98, y: 0.18 }

  constructor() {
    makeAutoObservable(this, { shop: observableRef, shopPosition: observableRef })
  }
}

export class MayhemWindowState {
  status: 'normal' | 'maximized' | 'minimized' = 'normal'
  focus: 'focused' | 'blurred' = 'blurred'
  ready = false
  show = false
  trackedBounds: Electron.Rectangle | null = null
  championId = 0
  hovered = false
  ocrAvailable = true
  titles: string[] = []
  shopOpen = false
  owned: number[] = []
  clicked = -1

  constructor() {
    makeAutoObservable(this, {
      titles: observableRef,
      owned: observableRef,
      trackedBounds: observableRef
    })
  }
}
