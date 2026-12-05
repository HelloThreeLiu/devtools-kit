<script setup>
/**
 * 假数据生成（PRD 4.3.10 / R3.1）
 * 双页签：按类型生成（12 类型 × 参数）/ 用户档案（11 字段自洽组合）
 * 批量 1–100；导出三格式（行文本 / JSON / CSV，仅作用于复制全部与主结果）
 * 页脚免责声明常驻（spec §2）；类型默认记住上次使用（settings.mockLastType）
 */
import { computed, onMounted, ref } from 'vue'
import Icon from '../../components/Icon.vue'
import {
  MOCK_DISCLAIMER,
  MOCK_TYPES,
  PROVINCE_OPTIONS,
  generateMock,
  generateProfiles,
} from '../../utils/convert/mockData/index.js'
import {
  listToCsv,
  listToJson,
  listToText,
  profilesToCsv,
  profilesToJson,
  profilesToText,
} from '../../utils/convert/mockData/exporters.js'
import { copyText } from '../../utils/clipboard.js'
import { useMainResult } from '../../utils/mainResult.js'
import { getSettings, recordHistory, saveSettings } from '../../utils/db.js'

const mode = ref('type') // type | profile
const saved = getSettings()
const typeId = ref(MOCK_TYPES.some((t) => t.id === saved.mockLastType) ? saved.mockLastType : 'name')
const count = ref(5)
const exportFmt = ref('text') // text | json | csv
const province = ref('') // '' = 全国随机
const includePrivate = ref(false)
const newEnergy = ref(false)

const list = ref([]) // 类型模式：string[]
const profiles = ref([]) // 档案模式：对象[]

const isProfile = computed(() => mode.value === 'profile')
const currentType = computed(() => MOCK_TYPES.find((t) => t.id === typeId.value) ?? MOCK_TYPES[0])
const provinceName = computed(() => PROVINCE_OPTIONS.find((p) => p.code === province.value)?.name ?? '')

const typeOpts = computed(() => {
  if (typeId.value === 'idcard') return province.value ? { province: province.value } : {}
  if (typeId.value === 'ipv4') return { includePrivate: includePrivate.value }
  if (typeId.value === 'plate') return { newEnergy: newEnergy.value }
  return {}
})

const fmts = [
  { id: 'text', label: '行文本' },
  { id: 'json', label: 'JSON' },
  { id: 'csv', label: 'CSV' },
]
const fmtLabel = computed(() => fmts.find((f) => f.id === exportFmt.value)?.label ?? '行文本')

const histInput = () =>
  isProfile.value
    ? `用户档案 × ${count.value}`
    : `${currentType.value.label} × ${count.value}${typeId.value === 'idcard' && province.value ? ` · ${provinceName.value}` : ''}`

const histOutput = () => {
  const first = isProfile.value ? profilesToJson(profiles.value.slice(0, 1)) : (list.value[0] ?? '')
  return String(first).slice(0, 200)
}

function generate() {
  if (isProfile.value) {
    profiles.value = generateProfiles(count.value)
  } else {
    list.value = generateMock(typeId.value, count.value, typeOpts.value)
    saveSettings({ mockLastType: typeId.value })
  }
  recordHistory('mock-data', histInput(), histOutput())
}

function setMode(id) {
  mode.value = id
  exportFmt.value = id === 'profile' ? 'json' : 'text'
}

const clampCount = () => {
  const n = Math.floor(Number(count.value) || 1)
  count.value = Math.min(100, Math.max(1, n))
}

const exportText = computed(() => {
  if (isProfile.value) {
    if (exportFmt.value === 'json') return profilesToJson(profiles.value)
    if (exportFmt.value === 'csv') return profilesToCsv(profiles.value)
    return profilesToText(profiles.value)
  }
  if (exportFmt.value === 'json') return listToJson(list.value)
  if (exportFmt.value === 'csv') return listToCsv(list.value)
  return listToText(list.value)
})

const mainLabel = computed(() =>
  isProfile.value ? `全部档案（${fmtLabel.value}）` : `全部 ${currentType.value.label}（${fmtLabel.value}）`,
)

/* Ctrl+Enter 复制主结果（PRD 4.2-2）：当前导出格式全文 */
useMainResult(() => ({ value: exportText.value, label: mainLabel.value }))

function onCopyRow(u, i) {
  copyText(u, `第 ${i + 1} 条`)
}

onMounted(generate)
</script>

<template>
  <div class="tool-body">
    <div class="block mock-controls">
      <div class="field-row">
        <div class="seg" role="group" aria-label="模式">
          <button type="button" :aria-pressed="!isProfile" @click="setMode('type')">按类型生成</button>
          <button type="button" :aria-pressed="isProfile" @click="setMode('profile')">用户档案</button>
        </div>
        <span class="grow"></span>
        <label for="mockCount" class="field-row" style="gap: 6px; font-size: var(--fs-12); color: var(--muted)">
          数量
          <input
            id="mockCount"
            v-model="count"
            class="input"
            style="width: 76px; height: 30px; padding: 0 8px; text-align: center"
            type="number"
            min="1"
            max="100"
            @change="clampCount"
          />
        </label>
        <button type="button" class="btn primary" @click="generate">
          <Icon name="swap" size="sm" />重新生成
        </button>
      </div>

      <div v-if="!isProfile" class="field-row">
        <div class="seg seg--wrap" role="group" aria-label="数据类型">
          <button
            v-for="t in MOCK_TYPES"
            :key="t.id"
            type="button"
            :aria-pressed="typeId === t.id"
            @click="typeId = t.id"
          >
            {{ t.label }}
          </button>
        </div>
      </div>

      <div v-if="!isProfile && typeId === 'idcard'" class="field-row">
        <label for="mockProvince" class="field-row" style="gap: 6px; font-size: var(--fs-12); color: var(--muted)">
          省份
          <select id="mockProvince" v-model="province" class="input" style="height: 30px; padding: 0 8px">
            <option value="">全国随机</option>
            <option v-for="p in PROVINCE_OPTIONS" :key="p.code" :value="p.code">{{ p.name }}</option>
          </select>
        </label>
      </div>

      <div v-if="!isProfile && typeId === 'ipv4'" class="field-row">
        <label class="field-row" style="gap: 6px; font-size: var(--fs-12); color: var(--muted)">
          <input v-model="includePrivate" type="checkbox" />
          含私有网段（10 / 172.16 / 192.168）
        </label>
      </div>

      <div v-if="!isProfile && typeId === 'plate'" class="field-row">
        <label class="field-row" style="gap: 6px; font-size: var(--fs-12); color: var(--muted)">
          <input v-model="newEnergy" type="checkbox" />
          新能源车牌（D/F + 6 位序号）
        </label>
      </div>

      <div class="field-row">
        <div class="seg" role="group" aria-label="导出格式">
          <button
            v-for="f in fmts"
            :key="f.id"
            type="button"
            :aria-pressed="exportFmt === f.id"
            @click="exportFmt = f.id"
          >
            {{ f.label }}
          </button>
        </div>
        <span class="grow"></span>
        <span class="tag">格式仅作用于「复制全部」与 Ctrl+Enter</span>
      </div>
    </div>

    <div class="block block--fill">
      <div class="block-head">
        <span>生成结果</span>
        <span class="tag">{{ isProfile ? `${profiles.length} 条档案` : `${list.length} 条 · ${currentType.label}` }}</span>
        <span class="grow"></span>
        <button type="button" class="btn btn--ghost" @click="copyText(exportText, mainLabel)">
          <Icon name="copy" size="sm" />复制全部
        </button>
      </div>
      <div class="pane">
        <div v-if="!isProfile" class="pane-scroll">
          <div v-for="(u, i) in list" :key="i" class="urow">
            <span class="urow-no" aria-hidden="true">{{ i + 1 }}</span>
            <code>{{ u }}</code>
            <button
              type="button"
              class="icon-btn"
              :aria-label="`复制第 ${i + 1} 条`"
              title="复制"
              @click="onCopyRow(u, i)"
            >
              <Icon name="copy" size="sm" />
            </button>
          </div>
        </div>
        <div v-else class="pane-scroll">
          <pre class="mock-export">{{ exportText }}</pre>
        </div>
        <div class="pane-foot">{{ MOCK_DISCLAIMER }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 控件行间距（同 uuid-controls 先例：.block 无自带 gap） */
.mock-controls {
  gap: var(--sp-10);
}

/* 12 类型按钮换行（.seg 默认不换行时会溢出） */
.seg--wrap {
  flex-wrap: wrap;
}

/* 档案模式导出文本 */
.mock-export {
  margin: 0;
  padding: var(--sp-10);
  font-family: monospace;
  font-size: var(--fs-12);
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
