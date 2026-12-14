<template>
  <MayhemTeamStats :team="team" :stats="stats" :enabled="enabled" :selected-band="selectedBand" />
  <ChampionBenchPanel :mayhem-stats="stats" />
  <SkinPickerPanel v-if="windowStore.settings.showSkinSelector && lcs.isConnected" />
  <ChampSelectOperations />
</template>

<script setup lang="ts">
import { ChampSelectOperations } from '@renderer-shared/components/champ-select-assistant'
import { useLeagueClientStore } from '@renderer-shared/shards/league-client/store'
import { useSecondaryWindowStore } from '@renderer-shared/shards/window-manager/store'

import ChampionBenchPanel from './champion-bench/ChampionBenchPanel.vue'
import MayhemTeamStats from './champion-bench/mayhem/MayhemTeamStats.vue'
import { useQq101MayhemStats } from './champion-bench/mayhem/useQq101MayhemStats'
import SkinPickerPanel from './skin-picker/SkinPickerPanel.vue'

const lcs = useLeagueClientStore()
const windowStore = useSecondaryWindowStore()
const { team, stats, enabled, selectedBand } = useQq101MayhemStats()
</script>
