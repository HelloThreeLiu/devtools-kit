<script setup>
/**
 * JWT 解码（PRD 4.3.9 / R1.8）
 * header / payload Base64URL 解码 → JSON 格式化展示 + 声明表格（exp / iat / nbf 自动转
 * 本地时间并标注「已过期 / 有效 / 未生效」）；signature 原样展示并标注「未验证」。
 * 首版仅解码不验签（验签需用户密钥，HMAC 验签列入后续评估）；容忍两段式与 Bearer 前缀。
 */
import { computed, onMounted, ref } from 'vue'
import Icon from '../../components/Icon.vue'
import { decodeJwt } from '../../utils/convert/jwt.js'
import { copyText } from '../../utils/clipboard.js'
import { useHistRecorder } from '../../utils/histRecorder.js'
import { useMainResult } from '../../utils/mainResult.js'
import { useReplay } from '../../utils/replay.js'
import { consumeEnterPayload } from '../../router.js'

const input = ref('')
const inputEl = ref(null)

/* 空态示例（段位经 decodeB64 实测：{"alg":"HS256"} / {"sub":"demo","exp":4102444800}） */
const EXAMPLE = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkZW1vIiwiZXhwIjo0MTAyNDQ0ODAwfQ.demo'

useReplay('jwt', (v) => (input.value = String(v ?? '')))

/* 历史记录：解码成功停顿 1s 后记 payload 压缩 JSON（≤200 字符，卸载自动清理） */
useHistRecorder('jwt', input, (v) => {
  const r = decodeJwt(v)
  return r.ok ? JSON.stringify(r.payload.obj).slice(0, 200) : null
})

/* Ctrl+Enter 复制主结果（PRD 4.2-2）：Payload 格式化 JSON（最常用复制物） */
useMainResult(() =>
  res.value.ok ? { value: res.value.payload.text, label: 'Payload JSON' } : null,
)

const res = computed(() => decodeJwt(input.value))
const err = computed(() => (res.value.ok ? '' : res.value.error || ''))

const partsLabel = computed(() => {
  if (!input.value) return '—'
  return res.value.ok ? (res.value.signatureMissing ? '两段式（无签名）' : '三段式') : '无法解析'
})

const headerAlg = computed(() => (res.value.ok ? String(res.value.header.obj.alg ?? '') : ''))
const headerTyp = computed(() => (res.value.ok ? String(res.value.header.obj.typ ?? '') : ''))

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
        <label for="jwtInput">JWT Token</label>
        <span class="tag">{{ partsLabel }}</span>
        <span class="grow"></span>
        <button type="button" class="btn btn--ghost" @click="input = ''; inputEl?.focus()">清空</button>
      </div>
      <textarea
        id="jwtInput"
        ref="inputEl"
        v-model="input"
        class="textarea"
        style="min-height: 88px"
        placeholder="粘贴 JWT（header.payload.signature），自动解码展示&#10;容忍两段式与 Bearer 前缀；段内换行 / 空白自动忽略"
        spellcheck="false"
      ></textarea>
      <div class="alert" :hidden="!err" role="alert">
        <Icon name="alert" />
        <span>{{ err }}</span>
      </div>
    </div>

    <template v-if="res.ok">
      <div class="block">
        <div class="block-head">
          <span>Header</span>
          <span v-if="headerAlg" class="tag">alg: {{ headerAlg }}</span>
          <span v-if="headerTyp" class="tag">typ: {{ headerTyp }}</span>
          <span class="grow"></span>
          <button type="button" class="btn btn--ghost" @click="copyText(res.header.text, 'Header')">
            <Icon name="copy" size="sm" />复制
          </button>
        </div>
        <div class="pane pane--text">
          <div class="pane-scroll">{{ res.header.text }}</div>
        </div>
      </div>

      <div class="block">
        <div class="block-head">
          <span>Payload 声明</span>
          <span class="tag">exp / iat / nbf 已转本地时间</span>
          <span class="grow"></span>
          <button type="button" class="btn btn--ghost" @click="copyText(res.payload.text, 'Payload')">
            <Icon name="copy" size="sm" />复制 JSON
          </button>
        </div>
        <div class="kvs">
          <div v-for="c in res.claims" :key="c.key" class="kv">
            <span class="k">{{ c.key }}</span>
            <span class="v">
              <span>{{ c.value }}</span>
              <span v-if="c.time" class="aside">{{ c.name }} {{ c.time }}</span>
              <span v-if="c.status" class="tag" :class="c.status === '有效' ? 'tag--ok' : 'tag--err'">
                {{ c.status }}
              </span>
            </span>
            <button
              type="button"
              class="icon-btn"
              :aria-label="`复制声明 ${c.key}`"
              :title="`复制声明 ${c.key}`"
              @click="copyText(c.value, c.key)"
            >
              <Icon name="copy" size="sm" />
            </button>
          </div>
        </div>
      </div>

      <div class="block block--fill">
        <div class="block-head">
          <span>Signature</span>
          <span class="tag">未验证</span>
          <span class="grow"></span>
          <button type="button" class="btn btn--ghost" :disabled="!res.signature" @click="copyText(res.signature, 'Signature')">
            <Icon name="copy" size="sm" />复制
          </button>
        </div>
        <div class="pane pane--text">
          <div class="pane-scroll">
            <template v-if="res.signature">{{ res.signature }}</template>
            <span v-else class="placeholder">
              两段式 token，无 signature 段。本工具仅解码展示，不校验签名（验签需密钥）。
            </span>
          </div>
        </div>
      </div>
    </template>

    <div v-else-if="!input" class="panel">
      <div class="panel-empty">
        粘贴 JWT 后自动解码：Header / Payload 格式化展示，声明表格标注时间状态，签名仅原样展示。
        <div class="examples">
          <button type="button" class="example" title="示例 token（sub=demo，exp=2100-01-01）" @click="input = EXAMPLE">
            示例 JWT
          </button>
        </div>
      </div>
    </div>
  </div>

  <footer class="statusbar">
    <span>仅解码展示，不校验签名（首版不验签）；全部本地计算，Token 不会上传</span>
  </footer>
</template>
