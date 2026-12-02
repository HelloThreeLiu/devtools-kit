<script setup>
/**
 * 哈希计算（PRD 4.3.6 / R1.3 增强）
 * MD5 / SHA-1 / SHA-256 / SHA-512 并行输出；经 preload node:crypto（浏览器 mock 为
 * Web Crypto + 纯 JS MD5）；大小写展示切换，默认小写。
 * R1.3 增强：MD5-16 行（取 32 位第 9–24 字符）、可选 Salt（前缀/后缀拼接，
 * UI 明示拼接规则，作用于送入全部算法的文本）、「随机字符串」一键生成（16/32 位，
 * crypto.getRandomValues 拒绝采样，生成后自动计算哈希）。
 */
import { computed, onMounted, ref, watch } from 'vue'
import Icon from '../../components/Icon.vue'
import { services } from '../../utils/utools.js'
import { copyText } from '../../utils/clipboard.js'
import { useHistRecorder } from '../../utils/histRecorder.js'
import { useMainResult } from '../../utils/mainResult.js'
import { useReplay } from '../../utils/replay.js'
import { consumeEnterPayload } from '../../router.js'
import { composeSalt, md5Short, randomString, saltRuleText } from '../../utils/convert/hash.js'

const input = ref('')
const inputEl = ref(null)
const upper = ref(false)
const loading = ref(false)
const hashes = ref({ md5: '', sha1: '', sha256: '', sha512: '' })
let seq = 0 // 防止慢请求晚到覆盖新结果

// preload 加载失败时 services 为空对象（utils/utools.js 兜底），此处显式防御
const hashAvailable = () => typeof services.hash === 'function'

/* ---------- R1.3 Salt：作用于送入全部算法的文本（前缀/后缀拼接） ---------- */
const salt = ref('')
const saltMode = ref('prefix') // prefix | suffix

/** 实际参与摘要计算的文本；输入为空时恒为空串（不出现「仅 hash salt」的怪异态） */
const effective = computed(() => (input.value ? composeSalt(input.value, salt.value, saltMode.value) : ''))

useReplay('hash', (v) => (input.value = String(v ?? '')))

/* 历史记录：停顿 1s 后记录「实际参与计算的文本」的 md5 摘要（R1.3：Salt 启用时记拼接后
   文本，输入与摘要自洽可复算；输入为空时不记录；卸载自动清理；服务不可用时抛错由 recorder 静默跳过） */
useHistRecorder(
  'hash',
  () => effective.value,
  async (v) => (v ? 'md5: ' + (await services.hash(v, 'md5')) : null),
)

/* Ctrl+Enter 复制主结果（PRD 4.2-2）：全部摘要行全文 */
const allDigests = computed(() => rows.value.map((r) => `${r.k}: ${r.v}`).join('\n'))
useMainResult(() =>
  input.value && !loading.value && hashes.value.md5 ? { value: allDigests.value, label: '全部摘要' } : null,
)

const rows = computed(() => {
  const c = upper.value
  const f = (h) => (c ? h.toUpperCase() : h)
  return [
    { key: 'md5', k: 'MD5', v: f(hashes.value.md5) },
    { key: 'md516', k: 'MD5-16', v: f(md5Short(hashes.value.md5)) },
    { key: 'sha1', k: 'SHA-1', v: f(hashes.value.sha1) },
    { key: 'sha256', k: 'SHA-256', v: f(hashes.value.sha256) },
    { key: 'sha512', k: 'SHA-512', v: f(hashes.value.sha512) },
  ]
})

async function run() {
  const my = ++seq
  const text = effective.value
  if (!input.value) {
    hashes.value = { md5: '', sha1: '', sha256: '', sha512: '' }
    loading.value = false
    return
  }
  loading.value = true
  const algos = ['md5', 'sha1', 'sha256', 'sha512']
  if (!hashAvailable()) {
    if (my !== seq) return
    hashes.value = { md5: '不可用', sha1: '不可用', sha256: '不可用', sha512: '不可用' }
    loading.value = false
    return
  }
  const settled = await Promise.allSettled(algos.map((a) => services.hash(text, a)))
  if (my !== seq) return // 已有更新的输入
  const next = {}
  algos.forEach((a, i) => {
    next[a] = settled[i].status === 'fulfilled' ? settled[i].value : '不可用'
  })
  hashes.value = next
  loading.value = false
}

watch(effective, () => run())

/** R1.3：生成随机字符串填入输入框（watch 链自动重算摘要） */
function genRandom(len) {
  input.value = randomString(len)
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
        <label for="hashInput">输入文本（UTF-8）</label>
        <span class="grow"></span>
        <div class="seg" role="group" aria-label="大小写">
          <button type="button" :aria-pressed="!upper" @click="upper = false">小写</button>
          <button type="button" :aria-pressed="upper" @click="upper = true">大写</button>
        </div>
        <button type="button" class="btn btn--ghost" @click="input = ''; inputEl?.focus()">清空</button>
      </div>
      <textarea
        id="hashInput"
        ref="inputEl"
        v-model="input"
        class="textarea"
        style="min-height: 72px"
        placeholder="输入任意文本，四种算法并行计算"
        spellcheck="false"
      ></textarea>
    </div>

    <div class="block">
      <div class="block-head">
        <label for="hashSalt">Salt（可选）</label>
        <span class="tag">{{ saltRuleText(salt, saltMode) }}</span>
        <span class="grow"></span>
        <button
          type="button"
          class="btn btn--ghost"
          title="生成 16 位随机字符串填入输入框（A–Z a–z 0–9，crypto.getRandomValues）"
          @click="genRandom(16)"
        >
          随机16位
        </button>
        <button
          type="button"
          class="btn btn--ghost"
          title="生成 32 位随机字符串填入输入框（A–Z a–z 0–9，crypto.getRandomValues）"
          @click="genRandom(32)"
        >
          随机32位
        </button>
      </div>
      <div class="field-row">
        <div class="input-wrap">
          <input
            id="hashSalt"
            v-model="salt"
            class="input"
            placeholder="留空则直接计算原文"
            autocomplete="off"
            spellcheck="false"
          />
        </div>
        <div class="seg" role="group" aria-label="Salt 拼接方式">
          <button type="button" :aria-pressed="saltMode === 'prefix'" @click="saltMode = 'prefix'">前缀</button>
          <button type="button" :aria-pressed="saltMode === 'suffix'" @click="saltMode = 'suffix'">后缀</button>
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <span>摘要结果</span>
        <span v-if="loading" class="tag">计算中…</span>
        <span class="grow"></span>
        <button type="button" class="btn btn--ghost" :disabled="!hashes.md5" @click="copyText(allDigests, '全部摘要')">
          <Icon name="copy" size="sm" />复制全部
        </button>
      </div>
      <div v-if="!input" class="panel-empty">
        输入文本后自动计算 MD5 / MD5-16 / SHA-1 / SHA-256 / SHA-512；需要加盐或随机测试串时使用下方 Salt 区。
        <div class="examples">
          <button type="button" class="example" @click="input = 'abc'">abc</button>
        </div>
      </div>
      <template v-else>
        <div v-for="r in rows" :key="r.key" class="kv">
          <span class="k">{{ r.k }}</span>
          <span class="v">{{ r.v || '…' }}</span>
          <button
            type="button"
            class="icon-btn"
            :disabled="!r.v"
            :aria-label="`复制 ${r.k} 摘要`"
            :title="`复制 ${r.k} 摘要`"
            @click="copyText(r.v, r.k)"
          >
            <Icon name="copy" size="sm" />
          </button>
        </div>
      </template>
    </div>
  </div>

  <footer class="statusbar">
    <span>哈希在本地计算，不会上传任何内容</span>
  </footer>
</template>
