import type { AramhexBand } from '@shared/data-sources/aramhex'
import { makeAutoObservable, observableRef } from 'mobx'

export class MayhemWindowSettings {
  pinned = true
  opacity = 1
  enabled = true
  band: AramhexBand | 'all' = 'all'

  constructor() {
    makeAutoObservable(this)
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
  clicked = -1

  constructor() {
    makeAutoObservable(this, { titles: observableRef, trackedBounds: observableRef })
  }
}
