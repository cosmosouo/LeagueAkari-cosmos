import 'reflect-metadata'

import '@renderer-shared/assets/css/tailwind.css'

import App from '@mayhem-window/App.vue'
import '@renderer-shared/assets/css/base-styles.css'
import '@renderer-shared/assets/css/lol-view.css'
import { i18next } from '@renderer-shared/i18n'
import { createManager } from '@renderer-shared/shards'
import { AkariProtocolRenderer } from '@renderer-shared/shards/akari-protocol'
import { AppCommonRenderer } from '@renderer-shared/shards/app-common'
import { ExtraAssetsRenderer } from '@renderer-shared/shards/extra-assets'
import { AkariIpcRenderer } from '@renderer-shared/shards/ipc'
import {
  LeagueClientRenderer,
  type LeagueClientRendererConfig
} from '@renderer-shared/shards/league-client'
import { LoggerRenderer } from '@renderer-shared/shards/logger'
import { PiniaMobxUtilsRenderer } from '@renderer-shared/shards/pinia-mobx-utils'
import { SettingUtilsRenderer } from '@renderer-shared/shards/setting-utils'
import { SetupInAppScopeRenderer } from '@renderer-shared/shards/setup-in-app-scope'
import { WindowManagerRenderer } from '@renderer-shared/shards/window-manager'
import { ChampionDataRenderer } from '@secondary-window/shards/champion-data'
import I18nextVue from 'i18next-vue'
import { createPinia } from 'pinia'
import { createApp } from 'vue'

const manager = createManager()
manager.use(AkariIpcRenderer)
manager.use(AkariProtocolRenderer)
manager.use(AppCommonRenderer)
manager.use(ExtraAssetsRenderer)
manager.use(ChampionDataRenderer)
manager.use(LeagueClientRenderer, {
  subscribeState: {
    gameData: true,
    gameflow: false,
    summoner: false,
    champSelect: false,
    chat: false,
    matchmaking: false,
    lobby: false,
    lobbyTeamBuilder: false,
    login: false,
    honor: false
  }
} satisfies LeagueClientRendererConfig)
manager.use(LoggerRenderer)
manager.use(PiniaMobxUtilsRenderer)
manager.use(SettingUtilsRenderer)
manager.use(SetupInAppScopeRenderer)
manager.use(WindowManagerRenderer)

const app = createApp(App).use(createPinia()).use(I18nextVue, { i18next }).use(manager)
await manager.setup()
app.mount('#app')
