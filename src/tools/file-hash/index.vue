<script setup>
/**
 * 文件哈希（PRD 4.3.11 / R2.4 核心，W13）
 * 多选文件（对话框 + 拖拽尽力）× 五算法勾选（默认 MD5）× 流式进度 + 取消/重算
 * hex 小写恒定；启动/轮询/取消三段式桥接（contextIsolation 不可跨回调）
 */
import { computed, onUnmounted, ref } from 'vue'
import Icon from '../../components/Icon.vue'
import { bytesFmt, FORMAT_ALGOS, groupByAlgoHash } from '../../utils/convert/fileHash.js'
import { copyText } from '../../utils/clipboard.js'
import { services, inUtoolsEnv } from '../../utils/utools.js'
import { useMainResult } from '../../utils/mainResult.js'
import { recordHistory } from '../../utils/db.js'
import { toast } from '../../utils/toast.js'

const ALGO_LABELS = [
  { id: 'md5', label: 'MD5' },
  { id: 'sha1', label: 'SHA-1' },
  { id: 'sha256', label: 'SHA-256' },
  { id: 'sha512', label: 'SHA-512' },
  { id: 'crc32', label: 'CRC32' },
]

const files = ref([]) // { key, name, path?, bytes?, size, jobId?, status, pct, processed, algos, error }
const selected = ref(['md5']) // 算法勾选，默认仅 MD5
const dragging = ref(false)
const fileInputEl = ref(null)
const baseline = ref('md5') // 对比基准算法
const dupOnly = ref(false) // 仅看重复

/** done 文件按基准算法分组（重复组在前）；基准算法切换只影响展示层，复制语义不变 */
const doneGroups = computed(() => {
  const done = files.value.filter((f) => f.status === 'done')
  return groupByAlgoHash(done, baseline.value)
})
const notDoneFiles = computed(() => files.value.filter((f) => f.status !== 'done'))
const hasDup = computed(() => doneGroups.value.dup.length > 0)

/** done 但缺基准算法结果的文件（分批不同算法集后切换基准的场景）：恒显示，不受 dupOnly 门控 */
const uncomputedFiles = computed(() =>
  files.value.filter((f) => f.status === 'done' && !f.algos[baseline.value]),
)

const timers = new Map()

const running = computed(() => files.value.some((f) => f.status === 'running'))
const doneCount = computed(() => files.value.filter((f) => f.status === 'done').length)
const totalPct = computed(() => {
  const n = files.value.length
  return n ? Math.round(files.value.reduce((s, f) => s + f.pct, 0) / n) : 0
})

const resultText = computed(() =>
  files.value
    .filter((f) => f.status === 'done')
    .map((f) => {
      const lines = [`# ${f.name}（${bytesFmt(f.size)}）`]
      for (const [a, hex] of Object.entries(f.algos)) lines.push(`${a}: ${hex}`)
      return lines.join('\n')
    })
    .join('\n\n'),
)

const mainLabel = computed(() => `文件哈希结果（${doneCount.value} 文件）`)

/* Ctrl+Enter 复制主结果：全部完成文件的哈希清单 */
useMainResult(() => ({ value: resultText.value, label: mainLabel.value }))

/** 拖拽尽力：uTools 内 webUtils.getPathForFile / File.path；浏览器走 bytes */
function uToolsPathOf(f) {
  try {
    if (typeof window !== 'undefined' && window.electron?.webUtils?.getPathForFile) {
      return window.electron.webUtils.getPathForFile(f)
    }
  } catch (err) {
    /* fallthrough */
  }
  return typeof f.path === 'string' && f.path ? f.path : ''
}

function addEntry({ name, path, bytes, size }) {
  files.value.push({
    key: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    path: path ?? '',
    bytes: bytes ?? null,
    size: size ?? 0,
    jobId: '',
    status: 'pending', // pending | running | done | error | canceled
    pct: 0,
    processed: 0,
    algos: {},
    error: '',
  })
}

async function addBrowserFile(f) {
  const bytes = await f.arrayBuffer()
  addEntry({ name: f.name, bytes, size: f.size })
}

function addPaths(paths) {
  for (const p of paths || []) {
    const name = p.replace(/[\\/]+$/, '').split(/[\\/]/).pop()
    addEntry({ name, path: p, size: null })
  }
}

function pickFiles() {
  if (inUtoolsEnv) {
    try {
      addPaths(services.pickFiles({ title: '选择要计算哈希的文件' }))
    } catch (e) {
      toast(e.message)
    }
  } else {
    fileInputEl.value?.click()
  }
}

function onFileInputChange(e) {
  const fl = e.target.files || []
  for (const f of fl) addBrowserFile(f)
  e.target.value = ''
}

async function onDrop(e) {
  dragging.value = false
  const fl = e.dataTransfer?.files
  if (!fl || !fl.length) return
  for (const f of fl) {
    const path = inUtoolsEnv ? uToolsPathOf(f) : ''
    if (inUtoolsEnv && !path) {
      toast(`「${f.name}」无法获取文件路径，请改用「选择文件」`)
      continue
    }
    if (path) addEntry({ name: f.name, path, size: f.size })
    else await addBrowserFile(f)
  }
}

function removeFile(idx) {
  const f = files.value[idx]
  if (f.status === 'running') services.cancelHash(f.jobId)
  files.value.splice(idx, 1)
}

function toggleAlgo(id) {
  const i = selected.value.indexOf(id)
  if (i >= 0) selected.value.splice(i, 1)
  else selected.value.push(id)
}

function selectAllAlgos() {
  selected.value = FORMAT_ALGOS.slice()
}

function clearAlgos() {
  selected.value = []
}

async function hashOne(f) {
  f.status = 'running'
  f.pct = 0
  f.processed = 0
  f.algos = {}
  f.error = ''
  try {
    const params = inUtoolsEnv
      ? { filePath: f.path, algos: selected.value.filter((a) => a !== 'crc32'), crc32: selected.value.includes('crc32') }
      : { name: f.name, bytes: f.bytes, algos: selected.value.filter((a) => a !== 'crc32'), crc32: selected.value.includes('crc32') }
    const started = services.hashFile(params)
    f.jobId = started.jobId
    if (started.size) f.size = started.size
    poll(f)
  } catch (e) {
    f.status = 'error'
    f.error = e.message
  }
}

function poll(f) {
  const tick = async () => {
    if (f.status !== 'running') return
    try {
      const r = await services.hashProgress(f.jobId)
      if (f.status !== 'running') return // await 期间被取消/移除：丢弃过期轮询
      f.pct = r.pct
      f.processed = r.processed
      if (r.status === 'done') {
        f.status = 'done'
        f.algos = r.algos
        return
      }
      if (r.status !== 'running') {
        f.status = 'error'
        f.error = r.error || '任务不存在或已取消'
        return
      }
    } catch (err) {
      f.status = 'error'
      f.error = err.message
      return
    }
    timers.set(f.key, setTimeout(tick, 200))
  }
  tick()
}

async function startAll() {
  if (!files.value.length) {
    toast('请先选择或拖入文件')
    return
  }
  if (!selected.value.length) {
    toast('请至少勾选一种算法')
    return
  }
  for (const f of files.value) await hashOne(f)
  recordOnce()
}

function cancelAll() {
  for (const f of files.value) {
    if (f.status === 'running') {
      services.cancelHash(f.jobId)
      f.status = 'canceled'
    }
  }
}

let histTimer = null
function recordOnce() {
  clearTimeout(histTimer)
  histTimer = setTimeout(() => {
    const first = files.value.find((f) => f.status === 'done')
    if (!first) return
    recordHistory('file-hash', `${files.value.length} 个文件`, `${first.name}: ${first.algos.md5 ?? ''}`.slice(0, 200))
  }, 1000)
}

onUnmounted(() => {
  for (const t of timers.values()) clearTimeout(t)
  timers.clear()
  if (running.value) cancelAll()
})
</script>

<template>
  <div class="tool-body">
    <div class="block fh-controls">
      <div class="field-row">
        <button type="button" class="btn primary" @click="pickFiles">
          <Icon name="grid" size="sm" />选择文件
        </button>
        <input
          ref="fileInputEl"
          type="file"
          multiple
          class="fh-input"
          aria-label="选择要计算哈希的文件"
          @change="onFileInputChange"
        />
        <span
          class="fh-drop"
          :class="{ 'is-drag': dragging }"
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop.prevent="onDrop"
        >
          拖拽文件到此处（多选）
        </span>
        <span class="grow"></span>
        <button v-if="running" type="button" class="btn" @click="cancelAll">
          <Icon name="x" size="sm" />取消全部
        </button>
        <button v-else type="button" class="btn" :disabled="!files.length" @click="startAll">
          <Icon name="swap" size="sm" />计算 / 重算
        </button>
      </div>
      <div class="field-row">
        <div class="seg seg--wrap" role="group" aria-label="算法">
          <button
            v-for="a in ALGO_LABELS"
            :key="a.id"
            type="button"
            :aria-pressed="selected.includes(a.id)"
            @click="toggleAlgo(a.id)"
          >
            {{ a.label }}
          </button>
        </div>
        <span class="grow"></span>
        <button type="button" class="btn btn--ghost" @click="selectAllAlgos">全选</button>
        <button type="button" class="btn btn--ghost" @click="clearAlgos">清空</button>
        <span class="tag">默认仅 MD5</span>
      </div>
      <div v-if="files.length" class="field-row">
        <span class="tag">{{ files.length }} 个文件 · 完成 {{ doneCount }} · 总进度 {{ totalPct }}%</span>
      </div>
    </div>

    <div class="block block--fill">
      <div class="block-head">
        <span>文件与结果</span>
        <span class="grow"></span>
        <button v-if="resultText" type="button" class="btn btn--ghost" @click="copyText(resultText, mainLabel)">
          <Icon name="copy" size="sm" />复制全部
        </button>
      </div>
      <div class="pane">
        <div v-if="!files.length" class="pane-scroll fh-empty">选择或拖入文件后开始计算；大文件（GB 级）流式计算不占内存</div>
        <div v-else class="pane-scroll">
          <div v-if="notDoneFiles.length" class="fh-group">
            <div class="fh-group-head"><span class="tag">待完成 / 异常</span></div>
            <div v-for="(f, i) in notDoneFiles" :key="f.key" class="fh-file">
              <div class="field-row">
                <span class="urow-no" aria-hidden="true">{{ i + 1 }}</span>
                <code class="fh-name" :title="f.path || f.name">{{ f.name }}</code>
                <span class="tag">{{ bytesFmt(f.size) }}</span>
                <span class="grow"></span>
                <button type="button" class="icon-btn" :aria-label="`移除 ${f.name}`" title="移除" @click="removeFile(files.indexOf(f))">
                  <Icon name="x" size="sm" />
                </button>
              </div>
              <div v-if="f.status === 'running'" class="fh-progress" role="progressbar" :aria-valuenow="f.pct" aria-valuemin="0" aria-valuemax="100">
                <div class="fh-bar" :style="{ width: f.pct + '%' }"></div>
              </div>
              <div v-if="f.status === 'running'" class="tag">{{ f.pct }}% · {{ bytesFmt(f.processed) }} / {{ bytesFmt(f.size) }}</div>
              <div v-if="f.status === 'error'" class="alert" role="alert">{{ f.error }}</div>
              <div v-if="f.status === 'canceled'" class="tag">已取消</div>
            </div>
          </div>

          <div class="field-row fh-cmp-bar">
            <span class="tag">判重基准</span>
            <div class="seg seg--wrap" role="group" aria-label="判重基准算法">
              <button
                v-for="a in ALGO_LABELS"
                :key="a.id"
                type="button"
                :aria-pressed="baseline === a.id"
                @click="baseline = a.id"
              >
                {{ a.label }}
              </button>
            </div>
            <span style="font-size: var(--fs-12); color: var(--muted)">按判重基准算法的摘要判断文件是否相同；切换仅重排展示，不重算</span>
            <span class="grow"></span>
            <button type="button" class="btn btn--ghost" :aria-pressed="dupOnly" @click="dupOnly = !dupOnly">
              {{ dupOnly ? '✓ 仅看重复' : '仅看重复' }}
            </button>
          </div>

          <div v-for="g in doneGroups.dup" :key="`d-${g.hash}`" class="fh-group">
            <div class="field-row fh-group-head">
              <span class="tag" style="color: var(--danger, #e5484d)">重复 ×{{ g.files.length }} · {{ g.hash.slice(0, 8) }}</span>
            </div>
            <div v-for="f in g.files" :key="f.key" class="fh-file">
              <div class="field-row">
                <code class="fh-name" :title="f.path || f.name">{{ f.name }}</code>
                <span class="tag">{{ bytesFmt(f.size) }}</span>
                <span class="grow"></span>
                <button type="button" class="icon-btn" :aria-label="`移除 ${f.name}`" title="移除" @click="removeFile(files.indexOf(f))">
                  <Icon name="x" size="sm" />
                </button>
              </div>
              <div class="fh-algos">
                <div v-for="(hex, a) in f.algos" :key="a" class="field-row fh-algo-row">
                  <span class="tag">{{ a.toUpperCase() }}</span>
                  <code class="fh-hex" :style="a === baseline ? 'font-weight: 600' : undefined">{{ hex }}</code>
                  <span class="grow"></span>
                  <button type="button" class="icon-btn" :aria-label="`复制 ${a}`" title="复制" @click="copyText(hex, a.toUpperCase())">
                    <Icon name="copy" size="sm" />
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div v-if="!dupOnly" v-for="g in doneGroups.unique" :key="`u-${g.hash}`" class="fh-group">
            <div class="field-row fh-group-head"><span class="tag">唯一</span></div>
            <div v-for="f in g.files" :key="f.key" class="fh-file">
              <div class="field-row">
                <code class="fh-name" :title="f.path || f.name">{{ f.name }}</code>
                <span class="tag">{{ bytesFmt(f.size) }}</span>
                <span class="grow"></span>
                <button type="button" class="icon-btn" :aria-label="`移除 ${f.name}`" title="移除" @click="removeFile(files.indexOf(f))">
                  <Icon name="x" size="sm" />
                </button>
              </div>
              <div class="fh-algos">
                <div v-for="(hex, a) in f.algos" :key="a" class="field-row fh-algo-row">
                  <span class="tag">{{ a.toUpperCase() }}</span>
                  <code class="fh-hex" :style="a === baseline ? 'font-weight: 600' : undefined">{{ hex }}</code>
                  <span class="grow"></span>
                  <button type="button" class="icon-btn" :aria-label="`复制 ${a}`" title="复制" @click="copyText(hex, a.toUpperCase())">
                    <Icon name="copy" size="sm" />
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div v-if="uncomputedFiles.length" class="fh-group">
            <div class="field-row fh-group-head"><span class="tag">未算 {{ baseline.toUpperCase() }}</span></div>
            <div v-for="f in uncomputedFiles" :key="f.key" class="fh-file">
              <div class="field-row">
                <code class="fh-name" :title="f.path || f.name">{{ f.name }}</code>
                <span class="tag">{{ bytesFmt(f.size) }}</span>
                <span class="grow"></span>
                <button type="button" class="icon-btn" :aria-label="`移除 ${f.name}`" title="移除" @click="removeFile(files.indexOf(f))">
                  <Icon name="x" size="sm" />
                </button>
              </div>
              <div class="fh-algos">
                <div v-for="(hex, a) in f.algos" :key="a" class="field-row fh-algo-row">
                  <span class="tag">{{ a.toUpperCase() }}</span>
                  <code class="fh-hex">{{ hex }}</code>
                  <span class="grow"></span>
                  <button type="button" class="icon-btn" :aria-label="`复制 ${a}`" title="复制" @click="copyText(hex, a.toUpperCase())">
                    <Icon name="copy" size="sm" />
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div v-if="dupOnly && !hasDup" class="fh-empty">没有重复文件（按 {{ baseline.toUpperCase() }} 判重）</div>
        </div>
        <div class="pane-foot">大文件流式计算不整读内存；与 certutil / shasum 结果一致（真机走查项）；hex 恒小写</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fh-controls {
  gap: var(--sp-10);
}
.seg--wrap {
  flex-wrap: wrap;
}
.fh-drop {
  border: 1.5px dashed var(--border, #8886);
  border-radius: 8px;
  padding: 6px 14px;
  font-size: var(--fs-12);
  color: var(--muted);
}
.fh-drop.is-drag {
  color: var(--fg, inherit);
  border-color: currentColor;
}
.fh-input {
  display: none;
}
.fh-file {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border, #8884);
}
.fh-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fh-progress {
  height: 6px;
  border-radius: 3px;
  background: var(--border, #8884);
  overflow: hidden;
}
.fh-bar {
  height: 100%;
  background: currentColor;
  transition: width 120ms ease;
}
.fh-algos {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.fh-algo-row {
  gap: 6px;
}
.fh-hex {
  word-break: break-all;
}
.fh-empty {
  padding: var(--sp-10);
  color: var(--muted);
  font-size: var(--fs-12);
}
.fh-cmp-bar {
  gap: 8px;
  margin-top: 2px;
}
.fh-group {
  padding: 6px 0;
  border-bottom: 1px solid var(--border, #8884);
}
.fh-group-head {
  gap: 8px;
}
</style>
