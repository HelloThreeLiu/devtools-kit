<script setup>
/**
 * 单位换算（PRD 4.6.2 / R2.9）
 * 类别：长度 / 面积 / 重量 / 温度 / 数据大小（三口径：常用 1024 · 十进制 1000 · IEC 严格）/
 * 网络速率（独立量纲：传输率全系 1000 进位，含 Mb/s ↔ MB/s 换算）/ 时间
 * 动线：类别页签 → 输入数值 + 源单位 → 实时列出全部单位换算结果，点击结果行反向换算
 */
import { computed, onMounted, ref, watch } from 'vue'
import Icon from '../../components/Icon.vue'
import {
  UNIT_CATEGORIES,
  baseUnitOf,
  convert,
  convertAll,
  formatResult,
  parseHistInput,
  parseInput,
  unitOf,
} from '../../utils/convert/unitConvert.js'
import { copyText } from '../../utils/clipboard.js'
import { useHistRecorder } from '../../utils/histRecorder.js'
import { useMainResult } from '../../utils/mainResult.js'
import { useReplay } from '../../utils/replay.js'
import { consumeEnterPayload } from '../../router.js'

const cat = ref('length')
const input = ref('')
const inputEl = ref(null)
const from = ref(baseUnitOf('length'))

/* 数据大小三口径（真机反馈反-4）：同一页签内 seg 切换，默认常用（1024，GB=1024MB 日常习惯） */
const TAB_FAMILY = (id) => (id.startsWith('data') ? 'data' : id)
const dataStandards = computed(() => UNIT_CATEGORIES.filter((c) => TAB_FAMILY(c.id) === 'data'))
const tabs = computed(() => {
  const out = []
  const seen = new Set()
  for (const c of UNIT_CATEGORIES) {
    const fam = TAB_FAMILY(c.id)
    if (seen.has(fam)) continue
    seen.add(fam)
    out.push(c)
  }
  return out
})
const tabId = computed(() => TAB_FAMILY(cat.value))
const lastDataStd = ref('data')

function setTab(id) {
  cat.value = id === 'data' ? lastDataStd.value : id
  inputEl.value?.focus()
}

function setDataStd(id) {
  lastDataStd.value = id
  cat.value = id
}

/* 历史回填 / 直达指令带参：解析「数值 [单位]」，单位匹配则一并还原 */
function applyInput(v) {
  const s = String(v ?? '')
  const p = parseHistInput(s, cat.value)
  if (!p) {
    input.value = s
  } else {
    input.value = String(p.value)
    if (p.unitId) from.value = p.unitId
  }
  inputEl.value?.focus()
}
useReplay('unit-convert', applyInput)

/* 每类记忆各自的上次源单位；切换类别保留输入数值（设计 §6） */
const lastUnit = { length: baseUnitOf('length') }
watch(from, (u) => {
  lastUnit[cat.value] = u
})
watch(cat, (next) => {
  from.value = lastUnit[next] || baseUnitOf(next)
})

const catDef = computed(() => UNIT_CATEGORIES.find((c) => c.id === cat.value))
const parsed = computed(() => parseInput(input.value))
const err = computed(() => parsed.value.reason || '')

const rows = computed(() => {
  if (!parsed.value.ok) return []
  return convertAll(cat.value, parsed.value.value, from.value).map((r) => ({
    ...r,
    text: formatResult(r.value),
  }))
})

/** 源单位下拉项与结果行名称：符号 + 进制标注（数据大小三口径标注，反-4） */
function unitLabel(x) {
  return `${x.name} ${x.symbol}${x.note ? `（${x.note}）` : ''}`
}

/* 点击结果行反向：该单位设为源单位、其换算值填入输入框 */
function onRowClick(r) {
  input.value = r.text
  from.value = r.id
  inputEl.value?.focus()
}

/* 行内子元素（复制按钮）上的键盘事件不触发行反向 */
function onRowKeydown(e, r) {
  if (e.target !== e.currentTarget) return
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    onRowClick(r)
  }
}

/* 历史记录（PRD 4.7.1）：输入串「数值 [单位符号]」，输出为基准单位换算摘要，停顿 1s 写入 */
const histSource = computed(() => {
  const t = input.value.trim()
  return t ? `${t} ${unitOf(cat.value, from.value).symbol}` : ''
})
useHistRecorder('unit-convert', histSource, (v) => {
  const p = parseHistInput(v, cat.value)
  if (!p) return null
  const base = baseUnitOf(cat.value)
  const out = convert(cat.value, p.value, p.unitId || from.value, base)
  return `${formatResult(out)} ${unitOf(cat.value, base).symbol}`
})

/* Ctrl+Enter 复制（PRD 4.2-2）：全部结果多行文本 */
useMainResult(() => {
  if (!rows.value.length) return null
  return { value: rows.value.map((r) => `${r.text} ${r.symbol}`).join('\n'), label: '全部换算结果' }
})

onMounted(() => {
  const p = consumeEnterPayload()
  if (p) applyInput(String(p))
  else inputEl.value?.focus()
})
</script>

<template>
  <div class="tool-body">
    <div class="block cat-controls">
      <div class="seg" role="group" aria-label="单位类别">
        <button v-for="t in tabs" :key="t.id" type="button" :aria-pressed="tabId === t.id" @click="setTab(t.id)">
          {{ t.name }}
        </button>
      </div>
      <div v-if="tabId === 'data'" class="seg" role="group" aria-label="数据大小进位口径">
        <button
          v-for="s in dataStandards"
          :key="s.id"
          type="button"
          :aria-pressed="cat === s.id"
          :title="s.id === 'data' ? '日常习惯：字节系（KB/MB/GB）1024 进位（GB=1024MB）；比特系（Kb/Mb/Gb）恒按网络/通信惯例 1000 进位' : s.id === 'data-si' ? '硬盘标称（SI）：全系 1000 进位' : '严格二进制标注：KiB / MiB / GiB / TiB'"
          @click="setDataStd(s.id)"
        >
          {{ s.segLabel }}
        </button>
      </div>

      <div class="block-head">
        <label for="unitInput">数值与源单位（{{ catDef.name }}）</label>
        <span class="grow"></span>
        <button type="button" class="btn btn--ghost" @click="input = ''; inputEl?.focus()">清空</button>
      </div>
      <div class="field-row">
        <div class="input-wrap">
          <input
            id="unitInput"
            ref="inputEl"
            v-model="input"
            class="input"
            placeholder="如 1、-2.5、1e6"
            autocomplete="off"
            spellcheck="false"
            inputmode="decimal"
            :aria-invalid="err ? 'true' : undefined"
            aria-describedby="unitErr"
          />
        </div>
        <select v-model="from" class="input unit-select" aria-label="源单位">
          <option v-for="x in catDef.units" :key="x.id" :value="x.id">{{ unitLabel(x) }}</option>
        </select>
      </div>
      <div id="unitErr" class="alert" :hidden="!err" role="alert">
        <Icon name="alert" />
        <span>{{ err }}</span>
      </div>
    </div>

    <div class="panel" v-if="rows.length">
      <div class="panel-head">
        <span>换算结果（{{ catDef.name }} · 点击行反向换算）</span>
        <span class="grow"></span>
      </div>
      <div
        v-for="r in rows"
        :key="r.id"
        class="kv kv--click"
        :class="{ 'kv--src': r.isSource }"
        role="button"
        tabindex="0"
        :aria-label="`以 ${r.symbol} 为源单位反向换算`"
        @click="onRowClick(r)"
        @keydown="onRowKeydown($event, r)"
      >
        <span class="k">{{ unitLabel(r) }}</span>
        <span class="v">{{ r.text }}</span>
        <button
          type="button"
          class="icon-btn"
          :aria-label="`复制 ${r.symbol}`"
          :title="`复制 ${r.symbol}`"
          @click.stop="copyText(r.text, r.symbol)"
        >
          <Icon name="copy" size="sm" />
        </button>
      </div>
    </div>
    <div class="panel" v-else-if="!err">
      <div class="panel-empty">
        输入数值并选择源单位，得到本类别全部单位的换算结果；点击任意结果行可反向换算。
        <div class="examples">
          <button v-for="x in ['1', '1024', '-40', '1e6']" :key="x" type="button" class="example" @click="input = x">
            {{ x }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 类别页签行与数据口径行：.block 无自带 gap，避免两行粘连（同 uuid 反-1） */
.cat-controls {
  gap: var(--sp-8);
}

/* 源单位下拉：复用 .input 外观，按内容收紧宽度 */
.unit-select {
  flex: none;
  width: auto;
  max-width: 16em;
  height: var(--h-input);
}

/* 可点击结果行：hover / 键盘焦点提示反向（键可达：role=button + Enter/Space） */
.kv--click {
  cursor: pointer;
}
.kv--click:hover .v {
  color: var(--accent-text);
}
.kv--click:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

/* 源单位行标注 */
.kv--src .k {
  color: var(--accent-text);
}
</style>
