<template>
  <div class="offers">
    <div v-for="(card, index) in cards" :key="index" class="slot">
      <template v-if="card">
        <aside v-if="card.combo" class="synergy">
          <b>{{ t('synergy') }}</b>
          <AugmentDisplay :augment-id="card.combo.partner" :size="28" />
          <span>{{ resources.augments.name(card.combo.partner) }}</span>
          <strong>{{ percent(card.combo.winRate) }}</strong>
          <small>{{ t('mayhemTier.all') }}</small>
        </aside>
        <section class="strip" :class="[card.verdict, { thin: card.lowSample }]">
          <strong v-if="card.verdict || card.lowSample" class="verdict">
            {{
              t(
                card.lowSample
                  ? 'mayhemLowSample'
                  : card.verdict === 'best'
                    ? 'mayhemRecommended'
                    : 'reroll'
              )
            }}
          </strong>
          <div class="tier">
            <b>{{ card.rating ?? '—' }}</b>
          </div>
          <div class="win">
            <span>{{ t('win') }} · {{ t(`mayhemTier.${card.band ?? 'all'}`) }}</span>
            <strong>{{ percent(card.winRate) }}</strong>
          </div>
          <div class="pick">
            <span
              >{{ t('pick') }} <b>{{ percent(card.pickRate) }}</b></span
            >
            <span>{{ t('round', { round: card.round }) }}</span>
          </div>
          <div class="meta">
            <span v-if="card.delta != null"
              >{{ card.delta > 0 ? '+' : '' }}{{ card.delta.toFixed(1) }}pp</span
            >
            <span v-if="card.rank"
              >{{ rarityName(card.rarity) }} #{{ card.rank }}/{{ card.total }}</span
            >
            <span v-if="card.winRate == null">{{ t('mayhemStatsUnavailable') }}</span>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import AugmentDisplay from '@renderer-shared/components/widgets/AugmentDisplay.vue'
import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import { useTranslation } from 'i18next-vue'
import type { scoreOffer } from './offer'

defineProps<{ cards: ReturnType<typeof scoreOffer> }>()
const resources = useAkariResourceProvider()
const { t } = useTranslation('renderer', { keyPrefix: 'activity.championBench' })
const { t: translate } = useTranslation()
const rarityName = (rarity?: string) => translate(`qq101.rarities.${rarity ?? 'unknown'}`)
const percent = (value?: number | null) => (value == null ? '—' : `${(value * 100).toFixed(1)}%`)
</script>

<style scoped>
.offers {
  position: absolute;
  top: 0;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  pointer-events: none;
  font-variant-numeric: tabular-nums;
  color: #fff9e9;
  text-shadow: 0 1px 2px black;
}
.slot {
  width: 34.2vh;
  position: relative;
}
.strip {
  --edge: #e8c982;
  position: absolute;
  box-sizing: border-box;
  left: 50%;
  transform: translateX(-50%);
  top: 57.4vh;
  width: 26vh;
  height: 6.8vh;
  padding: 0.72vh 1.05vh 0.4vh;
  display: grid;
  grid-template-columns: 4.1vh 1fr auto;
  align-items: center;
  background: linear-gradient(120deg, #0a141bea, #06090df5);
  border: 1px solid var(--edge);
  border-radius: 0.65vh;
  color: #deddd9;
  font-size: 1.1vh;
  line-height: 1.18;
  white-space: nowrap;
}
.strip.best {
  --edge: #77f4dd;
  background: linear-gradient(125deg, #0b353dec, #051116fa);
  box-shadow:
    0 0 0 1px #5fe6d3,
    0 0 1.25vh #35d7df52;
}
.reroll {
  --edge: #ff9080;
}
.thin {
  --edge: #c8cbd7;
}
.verdict {
  color: var(--edge);
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  top: -1.36vh;
  padding: 0.2vh 1.4vh;
  font-size: 1.32vh;
  letter-spacing: 0.08em;
  border: 1px solid var(--edge);
  border-radius: 2vh;
  background: #081620;
}
.reroll .verdict {
  background: #2a1414;
}
.tier,
.tier b {
  display: grid;
  place-items: center;
  clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%);
}
.tier {
  width: 3vh;
  height: 3.4vh;
  background: var(--edge);
}
.tier b {
  width: 2.76vh;
  height: 3.12vh;
  background: #101d26;
  color: var(--edge);
  font-size: 1.62vh;
}
.win,
.pick {
  display: flex;
  flex-direction: column;
  gap: 0.16vh;
}
.win strong {
  color: white;
  font-size: 2.02vh;
  font-weight: 750;
}
.pick {
  border-left: 1px solid #ffffff30;
  padding-left: 0.9vh;
  text-align: right;
  gap: 0.48vh;
}
.pick b {
  color: #fff5cd;
  font-size: 1.25vh;
}
.meta {
  grid-column: 1 / -1;
  display: flex;
  justify-content: center;
  gap: 1.2vh;
  color: var(--edge);
  font-size: 1.04vh;
}
.synergy {
  position: absolute;
  left: 3.5vh;
  top: 20.3vh;
  width: 7.6vh;
  padding: 0.5vh 0.2vh;
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 0.24vh;
  background: #09151bf2;
  border: 1px solid #7ae7e3;
  border-radius: 0.6vh;
  text-align: center;
  font-size: 1.05vh;
}
.synergy b {
  color: #efd292;
}
.synergy strong {
  font-size: 1.45vh;
  color: #8ef6df;
}
</style>
