<template>
  <SettingsSection
    v-if="build && build.skillMasteries.length"
    section-id="skill-order"
    :title="t('opgg.champion.abilityBuild')"
  >
    <template #headerSuffix>
      <ExpandButton
        v-if="build.skillMasteries.length > 2"
        v-model:expanded="isSkillMasteriesExpanded"
      />
    </template>

    <div class="p-3">
      <SkillOrderDisplay
        v-for="(m, i) of build.skillMasteries.slice(0, isSkillMasteriesExpanded ? Infinity : 2)"
        :key="m.recommendationId"
        :rank="i + 1"
        :priority="m.skills"
        :order="m.orders[0] ?? []"
      >
        <template #metrics>
          <RecommendationStats :record="m" inline />
        </template>
      </SkillOrderDisplay>
    </div>
  </SettingsSection>
</template>

<script setup lang="ts">
import SettingsSection from '@renderer-shared/components/settings-navigation/SettingsSection.vue'
import SkillOrderDisplay from '@secondary-window/components/champion-statistics/SkillOrderDisplay.vue'
import { useTranslation } from 'i18next-vue'
import { ref, watchEffect } from 'vue'

import { useOpggPage } from '../context'
import ExpandButton from '@secondary-window/components/champion-statistics/ExpandButton.vue'
import RecommendationStats from './RecommendationStats.vue'

const { build } = useOpggPage()
const { t } = useTranslation()

const isSkillMasteriesExpanded = ref(false)

watchEffect(() => {
  if (!build.value?.skillMasteries.length) {
    isSkillMasteriesExpanded.value = false
  }
})
</script>
