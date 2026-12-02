<script setup>
/**
 * Cron 解析（PRD 4.4.2 / R2.7）
 * 标准 5 段（分 时 日 月 周）与 Quartz 6/7 段（秒 分 时 日 月 周 [年]）按段数自动识别布局；
 * 模式页签切换语义：标准（Vixie，日/周同时受限取 OR，周编号 0–7）↔ Quartz（AND，
 * `?` 与 L/W/# 特殊字符，周编号 1–7 且 1=周日）。
 * 输出：逐字段解析表格、中文描述、未来 5 次触发时间（本地时区，地平线 5 年）。
 * 支持范围（首版子集）：语法 `* ? n a-b a/b`；月/周名称；日 L、L-n、LW、nW；周 nL、n#m；
 * 别名 @yearly/@monthly/@weekly/@daily/@hourly 等；不支持环绕区间（50-10）与 @reboot。
 */
import { computed, onMounted, ref, watch } from 'vue'
import Icon from '../../components/Icon.vue'
import { describeCron, nextFires, parseCron } from '../../utils/convert/cron.js'
import { copyText } from '../../utils/clipboard.js'
import { useHistRecorder } from '../../utils/histRecorder.js'
import { useMainResult } from '../../utils/mainResult.js'
import { useReplay } from '../../utils/replay.js'
import { consumeEnterPayload } from '../../router.js'

const input = ref('')
const inputEl = ref(null)
const mode = ref('vixie') // vixie = 标准 | quartz = Quartz

useReplay('cron', (v) => {
  input.value = String(v ?? '')
})

/* 历史记录：解析成功停顿 1s 后记中文描述（卸载自动清理） */
useHistRecorder('cron', () => [input.value, mode.value], (src) => {
  const r = parseCron(src[0], { mode: src[1] })
  return r.ok ? describeCron(r).slice(0, 200) : null
})

/* Ctrl+Enter 复制主结果：中文描述 + 下次触发（最常用复制物） */
useMainResult(() => {
  if (!res.value.ok) return null
  const desc = describeCron(res.value)
  const next = nextList.value[0]
  const label = next ? `${desc}（下次 ${next.text}）` : desc
  return { value: label, label: 'Cron 描述' }
})

const res = computed(() => parseCron(input.value, { mode: mode.value }))
const err = computed(() => (res.value.ok ? '' : res.value.error || ''))
const description = computed(() => (res.value.ok ? describeCron(res.value) : ''))

/* 未来 5 次触发：输入/模式变化即重算；仅在解析成功且非高频表达式开销可忽略（纯集合回跳） */
const next = ref({ items: [], exhausted: true })
watch([input, mode], () => {
  if (!res.value.ok) {
    next.value = { items: [], exhausted: true }
    return
  }
  // 大输入防抖由 histRecorder 承担；此处同步重算即可（单次解析 < 1ms，搜索最坏 ~数千次日跳转）
  next.value = nextFires(res.value, Date.now(), { count: 5 })
}, { immediate: false })

const nextList = computed(() =>
  next.value.items.map((dt) => {
    const pad = (n) => String(n).padStart(2, '0')
    const text = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`
    const diff = dt.getTime() - Date.now()
    const rel = diff < 0 ? '' : diff < 60000 ? `${Math.ceil(diff / 1000)} 秒后` : diff < 3600000 ? `${Math.ceil(diff / 60000)} 分钟后` : diff < 86400000 ? `${Math.ceil(diff / 3600000)} 小时后` : `${Math.ceil(diff / 86400000)} 天后`
    return { text, rel }
  }),
)

const EXAMPLES = [
  { expr: '*/15 * * * *', mode: 'vixie' },
  { expr: '0 9 * * 1-5', mode: 'vixie' },
  { expr: '0 0 12 ? * MON-FRI', mode: 'quartz' },
  { expr: '0 0 0 L * ?', mode: 'quartz' },
]

function applyExample(e) {
  mode.value = e.mode
  input.value = e.expr
  inputEl.value?.focus()
}

onMounted(() => {
  const p = consumeEnterPayload()
  if (p) input.value = String(p)
  inputEl.value?.focus()
})
</script>

<template>
  <div class="tool-body">
    <div class="block">
      <div class="block-head">
        <label for="cronInput">Cron 表达式</label>
        <span class="grow"></span>
        <button type="button" class="btn btn--ghost" @click="input = ''; inputEl?.focus()">清空</button>
      </div>
      <div class="field-row">
        <div class="input-wrap">
          <input
            id="cronInput"
            ref="inputEl"
            v-model="input"
            class="input"
            placeholder="如 0 9 * * 1-5（标准 5 段）或 0 0 12 ? * MON-FRI（Quartz 6/7 段）"
            autocomplete="off"
            spellcheck="false"
          />
        </div>
        <div class="seg" role="group" aria-label="语义模式">
          <button type="button" :aria-pressed="mode === 'vixie'" title="标准 Vixie 语义：日/周同时受限取 OR；周编号 0–7（0/7=周日）" @click="mode = 'vixie'">标准</button>
          <button type="button" :aria-pressed="mode === 'quartz'" title="Quartz 语义：日/周受限取 AND；支持 ? 与 L/W/#；周编号 1–7（1=周日）" @click="mode = 'quartz'">Quartz</button>
        </div>
      </div>
      <div class="alert" :hidden="!err" role="alert">
        <Icon name="alert" />
        <span>{{ err }}</span>
      </div>
    </div>

    <template v-if="res.ok && input">
      <div class="panel">
        <div class="panel-head">
          <span>中文描述</span>
          <span class="grow"></span>
          <button type="button" class="btn btn--ghost" @click="copyText(description, 'Cron 描述')">
            <Icon name="copy" size="sm" />复制
          </button>
        </div>
        <div class="panel-hero"><code>{{ description }}</code></div>
      </div>

      <div class="panel">
        <div class="panel-head"><span>逐字段解析（{{ res.mode === 'quartz' ? 'Quartz 语义' : '标准语义' }}）</span></div>
        <div class="kvs">
          <div v-for="fd in res.fields" :key="fd.key" class="kv">
            <span class="k">{{ fd.name }}</span>
            <span class="v">
              <span>{{ fd.text }}</span>
              <span class="aside">原文 {{ fd.spec }}</span>
            </span>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <span>未来 5 次触发（本地时区）</span>
          <span v-if="next.exhausted" class="tag">地平线 5 年内不足 5 次</span>
          <span class="grow"></span>
        </div>
        <div v-if="nextList.length" class="kvs">
          <div v-for="(n, i) in nextList" :key="n.text" class="kv">
            <span class="k">第 {{ i + 1 }} 次</span>
            <span class="v">
              <span>{{ n.text }}</span>
              <span v-if="n.rel" class="aside">{{ n.rel }}</span>
            </span>
          </div>
        </div>
        <div v-else class="panel-empty">该表达式在 5 年内地平线内无触发时间（如 2 月 30 日这类永不成立的日子）。</div>
      </div>
    </template>

    <div v-else-if="!input" class="panel">
      <div class="panel-empty">
        输入 Cron 表达式后自动解析：逐字段解读、中文描述与未来 5 次触发时间。
        布局按段数自动识别（5 段 = 标准；6/7 段 = Quartz 含秒）；右上角模式页签切换语义——
        标准（日/周取 OR，周编号 0–7）与 Quartz（取 AND，支持 ? 与 L/W/#，周编号 1–7 且 1 = 周日）。
        <div class="examples">
          <button v-for="e in EXAMPLES" :key="e.expr" type="button" class="example" @click="applyExample(e)">
            {{ e.expr }}
          </button>
        </div>
      </div>
    </div>
  </div>

  <footer class="statusbar">
    <span>
      布局按段数自动识别（5 段无秒；6/7 段含秒）；支持 L / L-n / LW / nW（日）与 nL / n#m（周，仅
      Quartz）、月周名称与 @daily 等别名；不支持环绕区间（如 50-10）与 @reboot；全部本地计算
    </span>
  </footer>
</template>
