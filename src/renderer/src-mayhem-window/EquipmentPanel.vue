<template>
  <section
    ref="panel"
    class="shop-panel"
    :style="{ left: `${position.x}px`, top: `${position.y}px` }"
    @pointerdown.capture="startDrag"
    @pointermove="move"
    @pointerup="finish"
    @pointercancel="finish"
    @lostpointercapture="finish"
    @click.capture="guardClick"
  >
    <nav>
      <button
        v-for="tab in store.settings.shop.tabs"
        :key="tab"
        type="button"
        :aria-pressed="active === tab"
        @click="active = tab"
      >
        {{ t(`shop.${tab}`) }}
      </button>
    </nav>
    <header>
      <strong>{{ resources.champions.name(store.championId) }}</strong>
      <span>{{ t('dragShop') }}</span>
    </header>
    <template v-if="matches.length">
      <h3>{{ t('matchedEquipment') }}</h3>
      <div class="matches">
        <article v-for="item in matches" :key="item.itemId">
          <ItemDisplay :item-id="item.itemId" :size="36" />
          <b>{{ itemName(item.itemId) }}</b>
          <small>{{ resources.augments.name(item.augmentId) }}</small>
          <strong>{{ percent(item.winRate) }}</strong>
          <small>{{
            item.augmentId === DESTINY_ID
              ? `AramHex · ${t(`mayhemTier.${destiny?.band ?? 'all'}`)}`
              : t('heroItemRate')
          }}</small>
        </article>
      </div>
    </template>
    <div v-if="owned.length && !matches.length" class="muted">{{ t('noMatchedEquipment') }}</div>
    <header>
      <h3>{{ t(`shop.${active}`) }}</h3>
      <span v-if="rows.length"
        >{{
          current.source === 'opgg' ? t('mayhemAramReference') : t(`mayhemSource.${current.source}`)
        }}
        · {{ t('mayhemTier.all') }}</span
      >
    </header>
    <div v-if="rows.length" class="row labels">
      <span class="grow"></span><span>{{ t('pick') }}</span
      ><span>{{ t('win') }}</span>
    </div>
    <div v-for="(row, index) in rows" :key="index" class="row build">
      <div class="grow">
        <ItemDisplay v-for="(id, slot) in row.itemIds" :key="slot" :item-id="id" :size="30" />
        <b v-if="row.itemIds.length === 1">{{ itemName(row.itemIds[0]) }}</b>
      </div>
      <span>{{ row.pickRate == null ? '—' : percent(row.pickRate) }}</span>
      <strong>{{ percent(row.winRate) }}</strong>
    </div>
    <div v-if="!rows.length" class="muted">
      {{ t(loading ? 'mayhemLoading' : 'mayhemNoItems') }}
    </div>
  </section>
</template>

<script setup lang="ts">
import ItemDisplay from '@renderer-shared/components/widgets/ItemDisplay.vue'
import { useAkariResourceProvider } from '@renderer-shared/providers/akari-resource'
import { useInstance } from '@renderer-shared/shards'
import { WindowManagerRenderer } from '@renderer-shared/shards/window-manager'
import { useMayhemWindowStore } from '@renderer-shared/shards/window-manager/store'
import type { AramhexDestinyItems } from '@shared/data-sources/aramhex'
import type { MayhemShopBounds, MayhemShopTab } from '@shared/shards/window-manager'
import { useElementSize, useWindowSize } from '@vueuse/core'
import { useTranslation } from 'i18next-vue'
import { computed, onBeforeUnmount, ref, shallowRef, watch, watchEffect } from 'vue'

import { type ShopRow, matchingItems } from './equipment'
import { DESTINY_ID } from './offer'

const props = defineProps<{
  shop: Record<MayhemShopTab, { rows: ShopRow[]; source: string }>
  owned: number[]
  destiny: AramhexDestinyItems | null
  loading: boolean
}>()
const emit = defineEmits<{ layout: [bounds: MayhemShopBounds | null] }>()
const { t } = useTranslation('renderer', { keyPrefix: 'activity.championBench' })
const resources = useAkariResourceProvider()
const wm = useInstance(WindowManagerRenderer)
const store = useMayhemWindowStore()
const active = ref(store.settings.shop.defaultTab)
watch(
  () => store.settings.shop,
  (settings) => {
    active.value = settings.defaultTab
  }
)
const current = computed(() => props.shop[active.value])
const rows = computed(() =>
  current.value.rows
    .filter((row) => row.itemIds.length && row.winRate >= 0 && row.winRate <= 1)
    .sort((a, b) => b.winRate - a.winRate)
    .slice(0, 6)
)
const matches = computed(() => matchingItems(props.owned, props.shop.items.rows, props.destiny))
const itemName = (id: number) => resources.items.display(id)?.name ?? id
const percent = (rate: number) => `${(rate * 100).toFixed(1)}%`

const panel = ref<HTMLElement>()
const viewport = useWindowSize()
const { width, height } = useElementSize(panel, undefined, { box: 'border-box' })
const rangeX = computed(() => Math.max(0, viewport.width.value - width.value))
const rangeY = computed(() => Math.max(0, viewport.height.value - height.value))
const drag = shallowRef<{ x: number; y: number; pointer: number }>()
const local = shallowRef<{ x: number; y: number }>()
const position = computed(() => {
  const saved = local.value ?? store.settings.shopPosition
  return { x: Math.round(saved.x * rangeX.value), y: Math.round(saved.y * rangeY.value) }
})
let suppressClick = false
const startDrag = (event: PointerEvent) => {
  suppressClick = false
  if (!event.ctrlKey || event.button !== 0 || !panel.value) return
  event.preventDefault()
  panel.value.setPointerCapture(event.pointerId)
  suppressClick = true
  drag.value = {
    x: event.clientX - position.value.x,
    y: event.clientY - position.value.y,
    pointer: event.pointerId
  }
}
const fraction = (pixel: number, range: number) =>
  Math.max(0, Math.min(1, pixel / Math.max(1, range)))
const move = (event: PointerEvent) => {
  if (drag.value?.pointer !== event.pointerId) return
  local.value = {
    x: fraction(event.clientX - drag.value.x, rangeX.value),
    y: fraction(event.clientY - drag.value.y, rangeY.value)
  }
  if (!event.ctrlKey) finish()
}
const finish = () => {
  if (!drag.value) return
  const { pointer } = drag.value
  drag.value = undefined
  if (panel.value?.hasPointerCapture(pointer)) panel.value.releasePointerCapture(pointer)
  if (local.value) void wm.mayhemWindow.setShopPosition(local.value)
}
const guardClick = (event: MouseEvent) => {
  if (suppressClick) event.stopPropagation()
}
watchEffect(
  () =>
    emit('layout', {
      ...position.value,
      width: width.value,
      height: height.value,
      dragging: !!drag.value
    }),
  { flush: 'post' }
)
onBeforeUnmount(() => {
  finish()
  emit('layout', null)
})
</script>

<style scoped>
.shop-panel {
  position: absolute;
  box-sizing: border-box;
  width: clamp(312px, 35vh, 464px);
  max-width: 100vw;
  max-height: 90vh;
  overflow-y: auto;
  scrollbar-width: thin;
  padding: 10px 14px 14px;
  background: linear-gradient(165deg, #0c202df7, #060c13fa 65%);
  color: #f3efdb;
  border: 1px solid #518e9a;
  border-top-color: #b2d8c6;
  border-radius: 8px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  box-shadow: 0 4px 22px #0006;
  touch-action: none;
}
nav,
header,
.row,
.grow {
  display: flex;
  align-items: center;
  gap: 6px;
}
nav {
  border-bottom: 1px solid #b8e9ff26;
}
button {
  flex: 1;
  font: inherit;
  font-weight: 600;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: #aabac9;
  padding: 7px 0;
  cursor: pointer;
}
button[aria-pressed='true'],
button:hover {
  color: #e6fff7;
  border-color: #62efe3;
  background: linear-gradient(transparent, #23d2c01a);
}
header {
  justify-content: space-between;
  margin: 10px 0;
  cursor: move;
}
header span,
small,
.labels,
.muted {
  color: #a6b9c7;
  font-size: 11px;
}
h3 {
  margin: 8px 0;
  color: #8febe7;
  font-size: 13px;
}
.matches {
  display: flex;
  gap: 6px;
}
article {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 2px 6px;
  border-radius: 5px;
  border: 1px solid #40757e;
  background: linear-gradient(#15415488, #08121aa1);
}
article b,
article small,
.grow b {
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
article strong,
.row strong {
  color: #f6d892;
  font-size: 14px;
}
.row {
  text-align: right;
}
.row > :not(.grow) {
  width: 48px;
}
.build {
  border-bottom: 1px solid #a4b7ce21;
  padding: 6px 0;
}
.grow {
  flex: 1;
  min-width: 0;
}
</style>
