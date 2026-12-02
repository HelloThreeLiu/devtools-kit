<script setup>
/**
 * 进制转换（PRD 4.3.5 / R2.2 增强）
 * 模式一「数值转换」：2/8/10/16 互转，支持小数（BigInt 精确有理数，52 位小数上限，
 * 循环小数标注截断位置）；0b/0o/0x 前缀自动识别；整数含 36 进制只读输出
 * 模式二「Hex ↔ 文本」：UTF-8 字节与 hex 双向，容忍空格 / 逗号 / 0x 前缀，
 * 输出格式可选（连续 / 空格分隔 / 0x 前缀）
 */
import { computed, onMounted, ref } from 'vue'
import Icon from '../../components/Icon.vue'
import { convertRadixFractional, hexToText, textToHex } from '../../utils/convert/radix.js'
import { copyText } from '../../utils/clipboard.js'
import { useHistRecorder } from '../../utils/histRecorder.js'
import { useMainResult } from '../../utils/mainResult.js'
import { useReplay } from '../../utils/replay.js'
import { consumeEnterPayload } from '../../router.js'

const mode = ref('num') // num = 数值转换 | hex = Hex ↔ 文本
const input = ref('')
const inputEl = ref(null)
const base = ref('auto') // 'auto' | 2 | 8 | 10 | 16

/* Hex 模式状态 */
const hexDir = ref('encode') // encode = 文本 → Hex | decode = Hex → 文本
const hexFormat = ref('contiguous') // contiguous | spaced | prefixed

useReplay('radix', (v) => setInput(String(v ?? '')))

/* 历史记录：按模式记录（首元素为输入原文，其余为参与计算的状态） */
useHistRecorder('radix', () => (mode.value === 'hex' ? [input.value, 'hex', hexDir.value, hexFormat.value] : [input.value, 'num', base.value]), (src) => {
  if (src[1] === 'hex') {
    const r = src[2] === 'decode' ? hexToText(src[0]) : textToHex(src[0], { format: src[3] })
    return r.ok ? r.hex ?? r.text : null
  }
  const r = convertRadixFractional(src[0], src[2] === 'auto' ? 10 : src[2])
  return r.ok ? r.outputs.dec.text : null
})

/* Ctrl+Enter 复制主结果（PRD 4.2-2） */
useMainResult(() => {
  if (mode.value === 'hex') {
    const r = hexRes.value
    if (!r.ok) return null
    return { value: hexDir.value === 'decode' ? r.text : r.hex, label: hexDir.value === 'decode' ? '文本' : 'Hex' }
  }
  return res.value.ok ? { value: res.value.outputs.dec.text, label: '十进制' } : null
})

const bases = [
  { id: 'auto', label: '自动' },
  { id: 2, label: '2 进制' },
  { id: 8, label: '8 进制' },
  { id: 10, label: '10 进制' },
  { id: 16, label: '16 进制' },
]

const hexDirs = [
  { id: 'encode', label: '文本 → Hex' },
  { id: 'decode', label: 'Hex → 文本' },
]

const hexFormats = [
  { id: 'contiguous', label: '连续' },
  { id: 'spaced', label: '空格分隔' },
  { id: 'prefixed', label: '0x 前缀' },
]

/* ---------- 数值模式 ---------- */
const res = computed(() => convertRadixFractional(input.value, base.value === 'auto' ? 10 : base.value))
const err = computed(() => (res.value.ok === false && !res.value.empty ? res.value.error : ''))

const rows = computed(() => {
  if (!res.value.ok) return []
  const o = res.value.outputs
  const list = [
    { key: 'bin', k: '二进制', v: o.bin },
    { key: 'oct', k: '八进制', v: o.oct },
    { key: 'dec', k: '十进制', v: o.dec },
    { key: 'hex', k: '十六进制', v: o.hex },
  ]
  if (res.value.isInteger) list.push({ key: 'b36', k: '三十六进制', v: { text: o.b36, exact: true, truncatedAt: null } })
  return list
})

const affix = computed(() => {
  if (!res.value.ok) return ''
  const name = { 2: '二', 8: '八', 10: '十', 16: '十六' }[res.value.base]
  return (res.value.detected ? '前缀识别 · ' : '') + `${name}进制`
})

const baseName = computed(() => {
  const b = base.value === 'auto' ? res.value.base : base.value
  return { 2: '二', 8: '八', 10: '十', 16: '十六' }[b] || '十'
})

/* ---------- Hex 模式 ---------- */
const hexRes = computed(() => (hexDir.value === 'decode' ? hexToText(input.value) : textToHex(input.value, { format: hexFormat.value })))
const hexErr = computed(() => (hexRes.value.ok === false && !hexRes.value.empty ? hexRes.value.error : ''))
const hexOut = computed(() => (hexRes.value.ok ? (hexDir.value === 'decode' ? hexRes.value.text : hexRes.value.hex) : ''))

function setInput(v) {
  input.value = v
  inputEl.value?.focus()
}

function setMode(m) {
  mode.value = m
  inputEl.value?.focus()
}

onMounted(() => {
  const p = consumeEnterPayload()
  if (p) setInput(String(p))
  else inputEl.value?.focus()
})
</script>

<template>
  <div class="tool-body">
    <div class="block">
      <div class="seg" role="group" aria-label="模式">
        <button type="button" :aria-pressed="mode === 'num'" @click="setMode('num')">数值转换</button>
        <button type="button" :aria-pressed="mode === 'hex'" @click="setMode('hex')">Hex ↔ 文本</button>
      </div>

      <div v-if="mode === 'num'" class="seg" role="group" aria-label="输入进制">
        <button
          v-for="b in bases"
          :key="String(b.id)"
          type="button"
          :aria-pressed="base === b.id"
          @click="base = b.id"
        >
          {{ b.label }}
        </button>
      </div>
      <div v-else class="seg" role="group" aria-label="方向">
        <button
          v-for="d in hexDirs"
          :key="d.id"
          type="button"
          :aria-pressed="hexDir === d.id"
          @click="hexDir = d.id"
        >
          {{ d.label }}
        </button>
        <template v-if="hexDir === 'encode'">
          <span class="grow"></span>
          <div class="seg" role="group" aria-label="输出格式">
            <button
              v-for="f in hexFormats"
              :key="f.id"
              type="button"
              :aria-pressed="hexFormat === f.id"
              @click="hexFormat = f.id"
            >
              {{ f.label }}
            </button>
          </div>
        </template>
      </div>

      <div class="block-head">
        <label for="radixInput">{{ mode === 'num' ? '输入数值（支持负号、小数与 0b / 0o / 0x 前缀）' : hexDir === 'encode' ? '输入文本（UTF-8）' : '输入 Hex（容忍空格 / 逗号 / 0x 前缀）' }}</label>
        <span class="grow"></span>
        <button type="button" class="btn btn--ghost" @click="setInput('')">清空</button>
      </div>
      <div class="input-wrap">
        <input
          id="radixInput"
          ref="inputEl"
          v-model="input"
          class="input"
          :placeholder="mode === 'num' ? '如 255、19.625、0xff、-42' : hexDir === 'encode' ? '如 你好、Hello' : '如 E4BDA0E5A5BD、0xE4 0xBD'"
          autocomplete="off"
          spellcheck="false"
          :aria-invalid="(mode === 'num' ? err : hexErr) ? 'true' : undefined"
          aria-describedby="radixErr"
        />
        <span v-if="input && mode === 'num' && res.ok" class="input-affix" aria-hidden="true">
          <Icon name="check" />
          {{ affix }}
        </span>
        <button v-show="input" type="button" class="input-clear" aria-label="清空" title="清空" @click="setInput('')">
          <Icon name="x" size="sm" />
        </button>
      </div>
      <div id="radixErr" class="alert" :hidden="!(mode === 'num' ? err : hexErr)" role="alert">
        <Icon name="alert" />
        <span>{{ mode === 'num' ? err : hexErr }}</span>
      </div>
    </div>

    <template v-if="mode === 'num'">
      <div class="panel" v-if="res.ok">
        <div class="panel-head">
          <span>转换结果（{{ baseName }}进制输入{{ res.isInteger ? '' : ' · 含小数' }}）</span>
          <span v-if="res.warning" class="tag">{{ res.warning }}</span>
          <span class="grow"></span>
        </div>
        <div v-for="r in rows" :key="r.key" class="kv">
          <span class="k">{{ r.k }}</span>
          <span class="v">
            <span>{{ r.v.text }}</span>
            <span v-if="r.v.truncatedAt" class="tag">循环小数 · 截断至 {{ r.v.truncatedAt }} 位</span>
          </span>
          <button type="button" class="icon-btn" :aria-label="`复制${r.k}`" :title="`复制${r.k}`" @click="copyText(r.v.text, r.k)">
            <Icon name="copy" size="sm" />
          </button>
        </div>
      </div>
      <div class="panel" v-else>
        <div class="panel-empty">
          输入一个数值，同时得到二 / 八 / 十 / 十六进制的全部结果；支持小数（精确换算，循环小数标注截断位置）。
          <div class="examples">
            <button v-for="x in ['255', '19.625', '0xff', '-42']" :key="x" type="button" class="example" @click="setInput(x)">
              {{ x }}
            </button>
          </div>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="panel" v-if="hexRes.ok">
        <div class="panel-head">
          <span>{{ hexDir === 'decode' ? '文本' : 'Hex 结果' }}</span>
          <span class="tag">{{ hexRes.byteLen }} 字节</span>
          <span class="grow"></span>
          <button type="button" class="btn btn--ghost" :disabled="!hexOut" @click="copyText(hexOut, hexDir === 'decode' ? '文本' : 'Hex')">
            <Icon name="copy" size="sm" />复制
          </button>
        </div>
        <div class="kv">
          <span class="k">{{ hexDir === 'decode' ? 'UTF-8' : 'HEX' }}</span>
          <span class="v"><span>{{ hexOut }}</span></span>
          <span></span>
        </div>
      </div>
      <div class="panel" v-else-if="input">
        <div class="panel-empty">—</div>
      </div>
      <div class="panel" v-else>
        <div class="panel-empty">
          UTF-8 字节与十六进制双向转换：文本 → Hex 可选连续 / 空格分隔 / 0x 前缀输出；Hex → 文本容忍空格、逗号与 0x 前缀。
          <div class="examples">
            <button v-for="x in ['你好', 'Hello']" :key="x" type="button" class="example" @click="setInput(x)">
              {{ x }}
            </button>
            <button type="button" class="example" @click="setInput('E4BDA0E5A5BD')">E4BDA0E5A5BD</button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
