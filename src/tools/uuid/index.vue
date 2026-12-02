<script setup>
/**
 * UUID / ULID 生成（PRD 4.5.1 / R2.1）
 * 版本选择 v4（随机）/ v7（RFC 9562 毫秒时间戳）/ ULID（Crockford Base32，同毫秒
 * Monotonic 递增可选）；批量 1–100；格式切换沿用现状（ULID 恒大写，格式页签置灰）
 */
import { computed, ref } from 'vue'
import Icon from '../../components/Icon.vue'
import { formatUuid, generateBatch } from '../../utils/convert/uuid.js'
import { copyText } from '../../utils/clipboard.js'
import { useMainResult } from '../../utils/mainResult.js'

const version = ref('v4') // v4 | v7 | ulid
const count = ref(5)
const format = ref('standard') // standard | none | upper
const monotonic = ref(false) // ULID 专用：同毫秒严格递增

const versions = [
  { id: 'v4', label: 'UUID v4' },
  { id: 'v7', label: 'UUID v7' },
  { id: 'ulid', label: 'ULID' },
]

const formats = [
  { id: 'standard', label: '标准' },
  { id: 'none', label: '无连字符' },
  { id: 'upper', label: '大写' },
]

const versionLabel = computed(() => versions.find((v) => v.id === version.value)?.label ?? 'v4')
const isUlid = computed(() => version.value === 'ulid')

const footText = computed(() => {
  if (version.value === 'v7') return '48 bit 毫秒时间戳 + 74 bit 随机（RFC 9562）· 点击行尾 ⧉ 复制单个'
  if (isUlid.value) return '48 bit 时间戳 + 80 bit 随机 · Crockford Base32 · 点击行尾 ⧉ 复制单个'
  return '128 bit 随机源 · 点击行尾 ⧉ 复制单个'
})

/** ULID 恒为大写（Crockford 规范），格式页签置灰（D5） */
const rawList = ref(generateBatch(count.value, version.value, 'standard', { monotonic: monotonic.value }))

/** 展示列表：UUID 应用当前格式；ULID 不套 formatUuid（小写归一会破坏字母表） */
const list = computed(() =>
  isUlid.value ? rawList.value : rawList.value.map((u) => formatUuid(u, format.value)),
)

const clampCount = () => {
  const n = Math.floor(Number(count.value) || 1)
  count.value = Math.min(100, Math.max(1, n))
  regenerate()
}

function regenerate() {
  rawList.value = generateBatch(count.value, version.value, 'standard', { monotonic: monotonic.value })
}

function setVersion(id) {
  version.value = id
  regenerate()
}

function setFormat(id) {
  format.value = id
}

function setMonotonic() {
  monotonic.value = !monotonic.value
  regenerate()
}

const allText = computed(() => list.value.join('\n'))

/* Ctrl+Enter 复制主结果（PRD 4.2-2）：全部 ID */
useMainResult(() => ({ value: allText.value, label: `全部 ${versionLabel.value}` }))

function onCopyRow(u, i) {
  copyText(u, `第 ${i + 1} 个`)
}
</script>

<template>
  <div class="tool-body">
    <div class="block uuid-controls">
      <div class="field-row">
        <div class="seg" role="group" aria-label="版本">
          <button
            v-for="v in versions"
            :key="v.id"
            type="button"
            :aria-pressed="version === v.id"
            @click="setVersion(v.id)"
          >
            {{ v.label }}
          </button>
          <button
            v-if="isUlid"
            type="button"
            :aria-pressed="monotonic"
            title="同毫秒内严格递增（80bit 随机位 +1，溢出进位时间）"
            @click="setMonotonic"
          >
            Monotonic
          </button>
        </div>
        <span class="grow"></span>
        <label for="uuidCount" class="field-row" style="gap: 6px; font-size: var(--fs-12); color: var(--muted)">
          数量
          <input
            id="uuidCount"
            v-model="count"
            class="input"
            style="width: 76px; height: 30px; padding: 0 8px; text-align: center"
            type="number"
            min="1"
            max="100"
            @change="clampCount"
          />
        </label>
        <button type="button" class="btn primary" @click="regenerate">
          <Icon name="swap" size="sm" />重新生成
        </button>
      </div>
      <div class="field-row">
        <div class="seg" role="group" aria-label="格式">
          <button
            v-for="f in formats"
            :key="f.id"
            type="button"
            :aria-pressed="format === f.id"
            :disabled="isUlid"
            :title="isUlid ? 'ULID 恒为大写 Crockford Base32，格式切换不可用' : undefined"
            @click="setFormat(f.id)"
          >
            {{ f.label }}
          </button>
        </div>
      </div>
    </div>

    <div class="block block--fill">
      <div class="block-head">
        <span>生成结果</span>
        <span class="tag">{{ list.length }} 个 · {{ versionLabel }}<template v-if="isUlid && monotonic"> · Monotonic</template></span>
        <span class="grow"></span>
        <button type="button" class="btn btn--ghost" @click="copyText(allText, `全部 ${versionLabel}`)">
          <Icon name="copy" size="sm" />复制全部
        </button>
      </div>
      <div class="pane">
        <div class="pane-scroll">
          <div v-for="(u, i) in list" :key="i" class="urow">
            <span class="urow-no" aria-hidden="true">{{ i + 1 }}</span>
            <code>{{ u }}</code>
            <button
              type="button"
              class="icon-btn"
              :aria-label="`复制第 ${i + 1} 个`"
              title="复制"
              @click="onCopyRow(u, i)"
            >
              <Icon name="copy" size="sm" />
            </button>
          </div>
        </div>
        <div class="pane-foot">{{ footText }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 版本行 / 格式行垂直间距：.block 无自带 gap，两行控件会粘连（真机反馈） */
.uuid-controls {
  gap: var(--sp-10);
}
</style>
