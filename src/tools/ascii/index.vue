<script setup>
/**
 * ASCII 码表（PRD 4.3.12 / R2.3）
 * 双向：文本 → 码点对照表（字符/十进制/十六进制/助记·非 ASCII 徽标）；码点 → 文本（混合进制容错）
 * 默认展示 0–127 全表查询
 */
import { computed, ref } from 'vue'
import Icon from '../../components/Icon.vue'
import { ASCII_TABLE, parseCodePoints, textToAsciiRows } from '../../utils/convert/ascii.js'
import { copyText } from '../../utils/clipboard.js'
import { useHistRecorder } from '../../utils/histRecorder.js'
import { useMainResult } from '../../utils/mainResult.js'

const tab = ref('text') // text（文本→码点）| table（全表）| codes（码点→文本）
const input = ref('')
const codesInput = ref('A 0x41 0x4E2D')
const codesError = ref('')

const tabs = [
  { id: 'text', label: '文本 → 码点' },
  { id: 'table', label: '0–127 全表' },
  { id: 'codes', label: '码点 → 文本' },
]

const rows = computed(() => (tab.value === 'text' ? textToAsciiRows(input.value) : []))
const codesOut = computed(() => {
  if (tab.value !== 'codes') return ''
  try {
    codesError.value = ''
    return parseCodePoints(codesInput.value)
  } catch (e) {
    codesError.value = e.message
    return ''
  }
})

const tableText = computed(() =>
  ASCII_TABLE.map((r) => `${r.dec.toString().padStart(3)}  0x${r.hex}  ${r.note || r.ch}`).join('\n'),
)

/* Ctrl+Enter：文本模式复制码点 CSV；码点模式复制结果文本 */
useMainResult(() => {
  if (tab.value === 'text') return { value: rows.value.map((r) => `${r.ch},${r.dec},0x${r.hex.replace('0x', '')}`).join('\n'), label: '码点表（CSV）' }
  if (tab.value === 'codes') return { value: codesOut.value, label: '码点解析结果' }
  return { value: tableText.value, label: 'ASCII 全表' }
})

useHistRecorder('ascii', input, (v) => {
  const rows2 = textToAsciiRows(v)
  if (!rows2.length) return ''
  const r = rows2[0]
  return `${v.slice(0, 60)} → ${r.ch} ${r.dec} ${r.hex}`.slice(0, 200)
})
</script>

<template>
  <div class="tool-body">
    <div class="block ascii-controls">
      <div class="seg" role="group" aria-label="页签">
        <button v-for="t in tabs" :key="t.id" type="button" :aria-pressed="tab === t.id" @click="tab = t.id">
          {{ t.label }}
        </button>
      </div>
    </div>

    <div v-if="tab === 'text'" class="block">
      <div class="field-row">
        <label for="asciiInput" class="grow" style="font-size: var(--fs-12); color: var(--muted)">输入文本（逐码点对照，超范围字符标注非 ASCII）</label>
        <button type="button" class="btn btn--ghost" @click="copyText(rows.map((r) => `${r.ch},${r.dec},0x${r.hex.replace('0x', '')}`).join('\n'), '码点表（CSV）')">
          <Icon name="copy" size="sm" />复制 CSV
        </button>
      </div>
      <textarea
        id="asciiInput"
        v-model="input"
        class="input"
        style="height: 88px; padding: 8px 10px; resize: vertical"
        placeholder="输入任意文本，如：A9 中"
      ></textarea>
    </div>

    <div v-if="tab === 'codes'" class="block">
      <div class="field-row">
        <label for="asciiCodes" class="grow" style="font-size: var(--fs-12); color: var(--muted)">码点序列（十进制 / 0x 十六进制 / h 后缀，空白逗号分号分隔）</label>
      </div>
      <input id="asciiCodes" v-model="codesInput" class="input" style="height: 32px; padding: 0 10px" type="text" spellcheck="false" />
      <div v-if="codesError" class="field-row" style="color: var(--danger, #e5484d); font-size: var(--fs-12)">{{ codesError }}</div>
    </div>

    <div class="block block--fill">
      <div class="block-head">
        <span>{{ tab === 'text' ? '码点对照' : tab === 'table' ? 'ASCII 0–127 全表' : '解析结果' }}</span>
        <span v-if="tab === 'text'" class="tag">{{ rows.length }} 个码点</span>
        <span class="grow"></span>
        <button v-if="tab === 'table'" type="button" class="btn btn--ghost" @click="copyText(tableText, 'ASCII 全表')">
          <Icon name="copy" size="sm" />复制全表
        </button>
        <button v-else-if="tab === 'codes'" type="button" class="btn btn--ghost" @click="copyText(codesOut, '码点解析结果')">
          <Icon name="copy" size="sm" />复制结果
        </button>
      </div>
      <div class="pane">
        <div v-if="tab === 'text'" class="pane-scroll">
          <div v-for="(r, i) in rows" :key="i" class="urow">
            <span class="urow-no" aria-hidden="true">{{ i + 1 }}</span>
            <code class="ascii-ch">{{ r.ch }}</code>
            <code class="ascii-dec">{{ r.dec }}</code>
            <code class="ascii-hex">{{ r.hex }}</code>
            <span v-if="r.note" class="tag">{{ r.note }}</span>
            <span class="grow"></span>
            <button type="button" class="icon-btn" :aria-label="`复制第 ${i + 1} 行`" title="复制" @click="copyText(`${r.ch} ${r.dec} 0x${r.hex.replace('0x', '')}`, `第 ${i + 1} 行`)">
              <Icon name="copy" size="sm" />
            </button>
          </div>
        </div>
        <div v-else-if="tab === 'table'" class="pane-scroll">
          <pre class="ascii-table">{{ tableText }}</pre>
        </div>
        <div v-else class="pane-scroll">
          <pre class="ascii-table">{{ codesOut }}</pre>
        </div>
        <div class="pane-foot">码点范围 0–0x10FFFF；超范围字符按 Unicode 码位展示并标注「非 ASCII」</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ascii-controls {
  gap: var(--sp-10);
}
.ascii-ch {
  min-width: 56px;
}
.ascii-dec {
  min-width: 64px;
}
.ascii-hex {
  min-width: 88px;
}
.ascii-table {
  margin: 0;
  padding: var(--sp-10);
  font-family: monospace;
  font-size: var(--fs-12);
  line-height: 1.6;
  white-space: pre;
}
</style>
