<template>
  <div class="flex h-full min-h-(--la-app-min-height) min-w-(--la-app-min-width) flex-col">
    <SetupInAppScope />
    <SecondaryWindowTitlebar
      :sources="sources"
      :active-tab="activeTab"
      @select="selectTab"
      @settings="router.push('/settings')"
    />
    <div
      v-if="automation.canAutoApplyRunes && championData.game.mayhemRunesDisabled"
      class="bg-la-card text-la-fg/75 px-3 py-1.5 text-center text-xs"
      role="status"
    >
      {{ t('opgg.automation.status.mayhemRunesDisabled') }}
    </div>
    <RouterView v-slot="{ Component, route: currentRoute }">
      <KeepAlive>
        <component
          :is="Component"
          :key="currentRoute.name ?? currentRoute.path"
          v-bind="currentRoute.name === 'sources' ? sourceViewProps : {}"
          class="h-0 min-h-0 flex-1"
        />
      </KeepAlive>
    </RouterView>
  </div>
</template>

<script setup lang="ts">
import { SetupInAppScope } from '@renderer-shared/shards/setup-in-app-scope/setup-in-app-scope-component'
import { useChampionDataAutomationStore } from '@renderer-shared/shards/champion-data-automation/store'
import type { ChampionDataSourceId } from '@shared/types/champion-data'
import { useTranslation } from 'i18next-vue'
import { computed } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'

import SecondaryWindowTitlebar from './components/SecondaryWindowTitlebar.vue'
import { provideChampionData } from './context'
import { useLanMobileBridge } from './lan-mobile-bridge'
import { useSecondarySettingsNavigation } from './settings/navigation'
import { useChampionDataSources } from './sources/use-champion-data-sources'

const router = useRouter()
const route = useRoute()
const { t } = useTranslation()
const automation = useChampionDataAutomationStore()

const championData = provideChampionData()
useSecondarySettingsNavigation()

const { sources, activeSource, selectSource } = useChampionDataSources()
useLanMobileBridge(championData, activeSource, selectSource)
const activeTab = computed(() => {
  if (route.name === 'activity') {
    return 'activity'
  }

  return route.name === 'sources' ? activeSource.value : null
})

const sourceViewProps = computed(() => ({
  activeSource: activeSource.value,
  hasVisibleSource: sources.value.length > 0
}))

const selectTab = (tab: ChampionDataSourceId | 'activity') => {
  if (tab === 'activity') {
    void router.push('/activity')
    return
  }

  selectSource(tab)
  void router.push('/champion-data')
}
</script>
