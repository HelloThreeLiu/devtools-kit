# 假数据生成 W12（UI 工具页 + 注册 + 文档同步）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付假数据生成工具页（类型/档案双页签 + 批量 + 导出三格式 + 免责声明 + 历史）并完成注册三件套与六文件文档同步，R3.1 整体收口。

**Architecture:** 遵循既有工具页模式（`uuid/index.vue` 的 seg/field-row/pane 结构 + `useMainResult` + `copyText`），双页签用 mode seg；导出三格式为纯函数（新增 `exporters.js`，TDD）；类型默认记住上次使用用 `settings.mockLastType`（spec §6「历史最近一次」意图的等价实现——settings 是 UI 偏好的正确存储，历史是内容记录，落档说明）；历史用 `recordHistory` 直记（生成类工具无响应式输入源，不适用 histRecorder 的 watch 防抖）。

**Tech Stack:** Vue 3 `<script setup>`、既有 main.css 设计令牌类、vitest（仅纯函数层）、静态审计脚本（validate-plugin / check-imports / check-payload-hooks / check-css-classes / check-match-regex / check-history-whitelist）。

**执行约定（对本仓库）：** 直接在 `main` 分支工作（仓库惯例），不 push；Windows + pwsh，工作目录 `F:\VibeCodingProject\devtools-kit`；git 中文提交信息 pwsh 显示乱码属显示层问题。

**W11 批次遗留交接（终审清单，本计划消化）：**
1. `generateMock` opts 透传契约测试（终审盲区 #1）→ Task 1；
2. `genCompany` 改 `rng.weighted(ORG_FORMS)`（权重闲置消歧）→ Task 1；
3. 两处裁剪口径落档 PRD（去重无标注 / 虚商号段未含）→ Task 5。

---

## 文件结构

| 动作 | 文件 | 职责 |
| --- | --- | --- |
| Create | `src/utils/convert/mockData/exporters.js` | 导出三格式纯函数（行文本/JSON/CSV，类型与档案两形态） |
| Modify | `src/utils/convert/mockData/commerce.js` | genCompany 组织形式改加权抽取（一行） |
| Modify | `src/utils/convert/mockData/index.js` | 追加 `MOCK_DISCLAIMER` 常量（免责文案单一出处） |
| Create | `src/tools/mock-data/index.vue` | 工具页（双页签） |
| Modify | `src/icons.js` | 新增 `dice` 图标 |
| Modify | `src/tools/index.js` | 注册表追加 mock-data 条目 |
| Modify | `public/plugin.json` | features 追加 mock-data（cmds 5 词） |
| Modify | `public/preload.js` | HISTORY_TOOL_IDS 白名单追加 `mock-data`（22 ≤ 24 上限） |
| Modify | `docs/PRD.md`、`CHANGELOG.md`、`README.md`、`docs/测试清单.md`、`docs/发布材料.md`、`docs/迭代计划.md`、`docs/superpowers/specs/2026-12-05-mock-data-design.md` | 文档同步 |
| Modify | `tests/mockData.spec.js` | 追加 exporters/weighted/透传测试 |

**本批次不做：** 输入正则直达（spec §3 落档）、按生日区间自定义身份证、虚商号段、重复项标注 UI。

---

### Task 1: 纯函数补强——exporters 三格式 + genCompany 加权 + 透传契约测试

**Files:**
- Create: `src/utils/convert/mockData/exporters.js`
- Modify: `src/utils/convert/mockData/commerce.js:61-65`（genCompany）
- Test: `tests/mockData.spec.js`

- [ ] **Step 1: 写失败测试**（追加到 `tests/mockData.spec.js` 末尾；顶部 import 区追加）

顶部追加（并入既有 mockData 相关 import 行，无重复导入）：

```js
import {
  csvEscape, listToCsv, listToJson, listToText,
  profilesToCsv, profilesToJson, profilesToText,
} from '../src/utils/convert/mockData/exporters.js'
```

末尾追加：

```js
describe('mockData W12 补强', () => {
  test('exporters：行文本 / JSON / CSV 三格式（类型与档案两形态）', () => {
    expect(listToText(['a', 'b'])).toBe('a\nb')
    expect(listToText([])).toBe('')
    expect(listToJson(['a', 'b'])).toBe('[\n  "a",\n  "b"\n]')
    expect(csvEscape('plain')).toBe('plain')
    expect(csvEscape('a,b')).toBe('"a,b"')
    expect(csvEscape('a"b')).toBe('"a""b"')
    expect(csvEscape('第一行\n第二行')).toBe('"第一行\n第二行"')
    expect(listToCsv(['x', 'y,z'])).toBe('value\nx\n"y,z"')
    const p = {
      name: '王伟', gender: 'male', birth: '1990-01-01', age: 36, phone: '13512345678',
      email: 'wang.wei@163.com', username: 'wangwei1', idCard: '110101199001010015',
      address: '北京市朝阳区人民路1号阳光花园1栋1单元101室', company: '北京市华宇科技有限公司',
      bankCard: '6222021234567890123',
    }
    expect(profilesToText([p])).toBe(
      'name: 王伟\ngender: male\nbirth: 1990-01-01\nage: 36\nphone: 13512345678\nemail: wang.wei@163.com\nusername: wangwei1\nidCard: 110101199001010015\naddress: 北京市朝阳区人民路1号阳光花园1栋1单元101室\ncompany: 北京市华宇科技有限公司\nbankCard: 6222021234567890123',
    )
    const csv = profilesToCsv([p])
    expect(csv.split('\n')[0]).toBe(
      'name,gender,birth,age,phone,email,username,idCard,address,company,bankCard',
    )
    expect(csv.includes('王伟')).toBe(true)
    expect(profilesToJson([p])).toBe(JSON.stringify([p], null, 2))
  })

  test('genCompany 组织形式加权分布（70/12/10/8，消歧后钉死口径）', () => {
    let ltd = 0
    const n = 600
    for (let i = 0; i < n; i++) {
      if (genCompany(rngOf(50 + i)).endsWith('有限公司')) ltd++
    }
    expect(ltd).toBeGreaterThanOrEqual(380) // 期望 420（70%），±3σ
    expect(ltd).toBeLessThanOrEqual(460)
  })

  test('generateMock opts 透传契约（W11 终审盲区钉死）', () => {
    const ids = generateMock('idcard', 5, { rng: rngOf(9), province: '44' })
    ids.forEach((id) => expect(id.startsWith('440')).toBe(true))
    const plates = generateMock('plate', 5, { rng: rngOf(10), newEnergy: true })
    plates.forEach((p) => expect(p.length).toBe(8))
    const priv = generateMock('ipv4', 20, { rng: rngOf(11), includePrivate: true })
    priv.forEach((ip) => expect(v4SpecialClass(ip.split('.').map(Number))).not.toBe('reserved'))
    const off = generateMock('phone', 100, { rng: rngOf(12), unique: false })
    expect(off.length).toBe(100)
  })
})
```

> 说明：`v4SpecialClass` / `generateMock` 已由 Task 7/10 的 import 引入；`genCompany` 已由 Task 8 引入。逐字对照加权分布期望：ORG_FORMS 权重 70/12/10/8，600 抽 70% ≈ 420，±3σ ≈ ±39 → [380, 460]（固定种子确定性断言）。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run tests/mockData.spec.js -t "mockData W12 补强"`
Expected: FAIL（exporters 模块不存在）；加权分布测试 FAIL（当前均匀抽取 70% 期望在容差外——均匀期望 25%，必低于 380）

- [ ] **Step 3: 实现 `src/utils/convert/mockData/exporters.js`**

```js
/**
 * 假数据生成 · 导出三格式（R3.1，W12）
 * 行文本 / JSON / CSV 纯函数；档案 CSV 表头固定 11 字段（与 genProfile 返回键一致）。
 */

const PROFILE_KEYS = [
  'name', 'gender', 'birth', 'age', 'phone', 'email',
  'username', 'idCard', 'address', 'company', 'bankCard',
]

/** 行文本：每行一条 */
export function listToText(list) {
  return (list ?? []).join('\n')
}

/** JSON：两空格缩进数组 */
export function listToJson(list) {
  return JSON.stringify(list ?? [], null, 2)
}

/** CSV 字段转义：含 逗号/引号/换行 时整段加引号、内部引号翻倍 */
export function csvEscape(value) {
  const s = String(value ?? '')
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

/** 类型模式 CSV：单列（表头 value） */
export function listToCsv(list, header = 'value') {
  return [header, ...(list ?? []).map((v) => csvEscape(v))].join('\n')
}

/** 档案行文本：每条按字段顺序多行 `key: value`，档案间空行分隔 */
export function profilesToText(profiles) {
  return (profiles ?? [])
    .map((p) => PROFILE_KEYS.map((k) => `${k}: ${p[k] ?? ''}`).join('\n'))
    .join('\n\n')
}

/** 档案 JSON：两空格缩进对象数组 */
export function profilesToJson(profiles) {
  return JSON.stringify(profiles ?? [], null, 2)
}

/** 档案 CSV：首行 11 字段表头 + 转义数据行 */
export function profilesToCsv(profiles) {
  const rows = (profiles ?? []).map((p) => PROFILE_KEYS.map((k) => csvEscape(p[k])).join(','))
  return [PROFILE_KEYS.join(','), ...rows].join('\n')
}
```

- [ ] **Step 4: `genCompany` 改加权抽取**（`src/utils/convert/mockData/commerce.js`）

```js
/** 公司名称：{市名}{字号}{行业}{组织形式}（组织形式按 ORG_FORMS 权重 70/12/10/8 加权） */
export function genCompany(rng) {
  const prov = rng.pick(PROVINCES)
  const city = rng.pick(prov.cities)
  return `${city.name}${rng.pick(COMPANY_FONTS)}${rng.pick(COMPANY_INDUSTRIES)}${rng.weighted(ORG_FORMS)[0]}`
}
```

（仅改最后一行：`rng.pick(ORG_FORMS)[0]` → `rng.weighted(ORG_FORMS)[0]`；`weighted` 默认取 e[1] 为权重，ORG_FORMS 条目 [label, weight] 恰好匹配且权重全为非负整数。）

- [ ] **Step 5: 跑测试确认通过**

Run: `npx vitest run tests/mockData.spec.js -t "mockData W12 补强"`
Expected: PASS（3 tests）

Run: `npm test`
Expected: 全绿（基线 557 + 3 = 560 passed | 1 skipped；既有「公司」测试 endsWith 断言不受加权影响）

- [ ] **Step 6: 提交**

```bash
git add src/utils/convert/mockData/exporters.js src/utils/convert/mockData/commerce.js tests/mockData.spec.js
git commit -m "feat(mock): 导出三格式纯函数/公司组织形式改加权抽取/generateMock 透传契约测试"
```

---

### Task 2: 免责声明常量 + dice 图标

**Files:**
- Modify: `src/utils/convert/mockData/index.js`（追加常量）
- Modify: `src/icons.js`（追加 dice）

- [ ] **Step 1: index.js 追加常量**（放在 `MOCK_TYPES` 定义之前）

```js
/** 页脚免责声明（spec §2 定稿文案，W12 UI 单一出处） */
export const MOCK_DISCLAIMER = '本工具所有数据均为随机生成，可能与真实信息雷同，仅供软件开发测试使用，请勿用于非法用途。'
```

- [ ] **Step 2: `src/icons.js` ICONS 对象内追加 dice**（追加在 `pipette` 行之后，保持 24 网格单线风格）

```js
  dice: '<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><circle cx="8.2" cy="8.2" r="1.4" fill="currentColor" stroke="none"/><circle cx="15.8" cy="8.2" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="8.2" cy="15.8" r="1.4" fill="currentColor" stroke="none"/><circle cx="15.8" cy="15.8" r="1.4" fill="currentColor" stroke="none"/>',
```

- [ ] **Step 3: 验证 + 提交**

Run: `npm test`
Expected: 全绿（557+3 基线不动，常量与图标无逻辑）

Run: `node -e "import('./src/icons.js').then(m => console.log(typeof m.ICONS.dice === 'string' && m.ICONS.dice.includes('rect') ? 'dice OK' : 'dice MISSING'))"`
Expected: `dice OK`

```bash
git add src/utils/convert/mockData/index.js src/icons.js
git commit -m "feat(mock): 免责声明常量 MOCK_DISCLAIMER 与 dice 图标"
```

---

### Task 3: 工具页 `src/tools/mock-data/index.vue`

**Files:**
- Create: `src/tools/mock-data/index.vue`

UI 页在本仓库无组件单测（21 个既有工具同口径），验证手段 = `npm run audit` 的 check-css-classes（扫描本文件 class 必须有 main.css 或 scoped 定义）+ Task 4 的 build。逐字照抄以下完整文件：

- [ ] **Step 1: 创建完整工具页**

```vue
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
```

- [ ] **Step 2: 静态审计（class 自检）**

Run: `node scripts/check-css-classes.js`
Expected: 通过（无缺失 class 报错；`mock-controls` / `seg--wrap` / `mock-export` 由 scoped 定义覆盖，其余复用 main.css 既有类）

Run: `node scripts/check-imports.js && node scripts/check-payload-hooks.js`
Expected: 通过

- [ ] **Step 3: 提交**

```bash
git add src/tools/mock-data/index.vue
git commit -m "feat(mock): 假数据生成工具页（类型/档案双页签、批量、导出三格式、免责声明）"
```

---

### Task 4: 注册三件套 + 全量 check

**Files:**
- Modify: `src/tools/index.js`（import + 条目）
- Modify: `public/plugin.json`（feature）
- Modify: `public/preload.js`（历史白名单）

- [ ] **Step 1: `src/tools/index.js`**

import 区追加（其他 MockData 相关 import 之后、组件 import 分组的末尾）：

```js
import MockDataTool from './mock-data/index.vue'
```

tools 数组末尾（unit-convert 条目之后）追加：

```js
  {
    id: 'mock-data',
    code: 'mock-data',
    name: '假数据生成',
    description: '11 类测试数据批量生成：手机号 / 身份证 / 地址等，含用户档案组合',
    icon: 'dice',
    category: 'text',
    priority: 'P1',
    cmds: ['假数据', '测试数据', 'mock', 'mock数据', 'fake'],
    keywords: 'mock fake 测试数据 身份证 手机号',
    component: MockDataTool,
  },
```

- [ ] **Step 2: `public/plugin.json`** features 数组末尾追加：

```json
    {
      "code": "mock-data",
      "description": "假数据生成：手机号 / 身份证 / 地址等 11 类测试数据批量生成",
      "cmds": ["假数据", "测试数据", "mock", "mock数据", "fake"]
    }
```

（注意前一个 feature 对象后补逗号；JSON 不得有尾逗号。）

- [ ] **Step 3: `public/preload.js`** HISTORY_TOOL_IDS 追加 `'mock-data'`：

```js
const HISTORY_TOOL_IDS = new Set([
  'timestamp', 'base64', 'base32', 'file-b64', 'url-codec', 'json', 'jwt', 'radix', 'hash',
  'aes', 'rsa', 'unicode', 'encoding', 'date-calc', 'cron', 'uuid', 'case-convert',
  'text-stat', 'qrcode', 'color', 'unit-convert', 'mock-data',
])
```

（22 ≤ MAX_HISTORY_TOOLS=24，无需改上限；check-history-whitelist.js 将验证注册表 22 项与白名单一致。）

- [ ] **Step 4: 全量 check**

Run: `npm run check`
Expected: validate-plugin（feature/注册表同步）✓、audit 五项（含 check-history-whitelist `22 个工具与 preload 历史白名单一致`、check-match-regex 无新增正则）✓、build ✓、check-dist ✓。**dist 体积将首次计入 mockData 模块（预计 +30~60 KB），如实记录数字。**

- [ ] **Step 5: 提交**

```bash
git add src/tools/index.js public/plugin.json public/preload.js
git commit -m "feat(mock): 注册假数据生成（plugin.json / 注册表 / 历史白名单）"
```

---

### Task 5: 文档同步（六文件）

**Files:**
- Modify: `docs/PRD.md`、`CHANGELOG.md`、`README.md`、`docs/测试清单.md`、`docs/发布材料.md`、`docs/迭代计划.md`、`docs/superpowers/specs/2026-12-05-mock-data-design.md`

逐文件精确编辑（先读目标文件定位锚点，再按给定内容插入；数字以文件实际为准——PRD 工具数应从 21 更新为 22，若实际不符以实际为基准保持前后一致）：

- [ ] **Step 1: `docs/PRD.md`**

① 修订记录表末尾追加一行：

```markdown
| v1.4 | 2026-12-05 | W11–W12 交付：R3.1 假数据生成（新工具，文本生成分类）——§4.1 树新增、新增 §4.3.10；工具数 21 → 22；两处口径落档（批量去重无重复标注 / 虚商号段未含） |
```

② §4.1 工具树「文本生成」分类下按既有格式追加「假数据生成」节点（参照相邻节点的树形写法）。

③ 新增 `#### 4.3.10 假数据生成（R3.1）` 小节（置于 §4.3.9 JWT 解码之后），内容：

```markdown
#### 4.3.10 假数据生成（R3.1）

- 定位：开发测试用随机假数据批量生成；归「文本生成」分类（P1，icon dice）；
- 11 类：手机号（真实运营商号段 + 8 位随机）/ 邮箱 / 人名（百家姓频次四档加权 + 分性别名字池，含拼音）/
  用户名昵称 / 公司名称（组织形式 70/12/10/8 加权）/ 学校名称 / 小区地址（真实省市区划）/
  身份证号（GB 11643-1999 MOD 11-2 校验位，真实区划码精简表，省份筛选，出生 1970–2005，
  顺序码奇偶 = 性别，女性下限 000）/ IP 地址（IPv4 公网默认排除特殊段、含私网开关；IPv6 RFC 5952 压缩）/
  银行卡号（公开常见测试 BIN + Luhn，非发卡行权威对照）/ 车牌号（省份简称 + 机关字母简化 + 序号去 I/O，新能源 D/F 开关）；
- 用户档案模式：一键生成 11 字段组合记录，字段自洽四规则（身份证生日 = 档案生日、顺序码奇偶 = 性别、
  邮箱含姓名拼音、住址省 = 身份证省）；
- 交互：批量 1–100、批内去重（重抽 10 次/项、耗尽保留）、导出三格式（行文本 / JSON / CSV）、
  历史正常记录（input = 类型×数量[·省份]，output = 首条样例截 200）、类型默认记住上次使用（settings.mockLastType）；
- 免责：工具页页脚常驻「本工具所有数据均为随机生成，可能与真实信息雷同，仅供软件开发测试使用，
  请勿用于非法用途。」；提审市场描述同步写明用途；
- 口径落档：① 批内去重不提供重复项标注（纯函数层返回 string[]，如需标注由 UI 按值统计）；
  ② 手机号段不含虚拟运营商专用段（170/171/162/165/167 等，有反馈再扩充）；③ 车牌序号组合为简化模拟、
  机关字母为常见集合简化；④ 不做输入正则直达（手机号/身份证正则会把用户粘贴的真实数据误呼出至本工具，
  语义不符，同 §4.4.2 Cron 落档理由）；⑤ 英文人名 / 海外地址 / 金额生成 / 按生日区间自定义身份证不做。
- 验收：docs/superpowers/specs/2026-12-05-mock-data-design.md §10（校验位官方向量、IP 边界、
  档案自洽、种子可复现等 43 项单测 + 真机走查清单）。
```

- [ ] **Step 2: `CHANGELOG.md`** 顶部 intro 段之后、`## [1.2.0]` 之前插入：

```markdown
## [1.3.0] - 未发布

### 新增

- 新工具「假数据生成」（R3.1）：11 类测试数据批量生成——手机号（真实运营商号段）/ 邮箱 /
  人名（百家姓频次加权 + 分性别名字池，带拼音）/ 用户名昵称 / 公司名称（组织形式加权）/
  学校名称 / 小区地址（真实省市区划）/ 身份证号（真实区划码 + GB 11643 MOD 11-2 校验位，
  省份筛选）/ IP 地址（IPv4 公网·含私网开关、IPv6 RFC 5952 压缩）/ 银行卡号（Luhn 校验位）/
  车牌号（新能源开关）；批量 1–100、批内去重、导出行文本 / JSON / CSV 三格式；
  「用户档案」页签一键生成姓名 / 生日 / 手机 / 邮箱 / 用户名 / 身份证 / 住址 / 公司 / 银行卡
  组合记录，字段间自洽（身份证生日 = 档案生日、顺序码奇偶 = 性别、邮箱含姓名拼音、
  住址省 = 身份证省）；页脚常驻免责声明；类型默认记住上次使用；纯本地随机生成、零依赖；
  不做输入正则直达（语义不符，同 Cron 落档口径）。
```

- [ ] **Step 3: `README.md`**

① 工具一览表「文本生成」分类区域追加一行（格式仿相邻行）：

```markdown
| 假数据生成 | 手机号 / 身份证 / 地址等 11 类测试数据批量生成，含用户档案组合与三格式导出 |
```

② 全文检索工具数量表述（应为「21」，如 `21 个`）：更新为 `22`（逐处核对，保持一致）。

- [ ] **Step 4: `docs/测试清单.md`** 末尾追加走查节（格式仿既有节）：

```markdown
## 假数据生成（R3.1，W12）

| 项 | 方法 |
| --- | --- |
| 双页签切换 | 按类型生成 ↔ 用户档案，导出格式默认随页签切换（text ↔ json） |
| 12 类型逐一生成 | 每类默认 5 条生成无报错，切类型即出结果 |
| 身份证省份筛选 | 选广东省生成 20 条全 44 开头；校验位抽查（与第三方校验工具对拍） |
| IPv4 含私网开关 | 默认无 10/172/192.168 段；勾选后出现且无组播/保留段 |
| 车牌新能源 | 勾选后全 8 位、第 3 字符 D/F |
| 档案自洽抽查 | 5 条档案：身份证生日 = 档案生日、顺序码奇偶 = 性别、邮箱含姓名拼音、住址省 = 身份证省 |
| 导出三格式 | 行文本 / JSON（可 JSON.parse）/ CSV（表头 11 字段、含逗号字段正确加引号——用住址或公司触发） |
| 复制链路 | 逐行复制 + 复制全部 + Ctrl+Enter（当前格式全文），剪贴板无首尾空白 |
| 免责声明 | 页脚常驻可见（亮/暗两版） |
| 历史记录 | 生成后面板出现「类型 × 数量」条目；二次进入工具类型默认上次使用 |
| 直达词 | 假数据 / 测试数据 / mock / mock数据 / fake 五词呼出 |
| 暗色模式 | 双页签 + 三格式下视觉走查 |
| 升级兼容 | 覆盖安装后历史与收藏完好（v1.2.0 → 本版） |
```

- [ ] **Step 5: `docs/发布材料.md`** 按既有格式追加 v1.3.0 草稿段（读文件确定标题层级后插入）：

```markdown
## v1.3.0（草稿，提审前定稿）

- 新增「假数据生成」：手机号、身份证号、地址等 11 类测试数据一键批量生成，
  支持用户档案组合与 JSON / CSV 导出，数据随机生成、仅供软件测试使用。
```

- [ ] **Step 6: `docs/迭代计划.md`**

① 修订记录表末尾追加：

```markdown
| v1.18 | 2026-12-05 | W12 交付（提前于排期窗口）：R3.1 假数据生成 UI 工具页（类型/档案双页签 + 导出三格式 + 免责声明 + 历史）+ 注册三件套（plugin.json / 注册表 / 历史白名单，22 工具）+ 导出纯函数与加权消歧 + 透传契约测试 + 六文件文档同步；全仓 560+ 单测全绿 + check 全绿。**R3.1 整体交付完成** |
```

② §10 状态跟踪 R3.1 行：`进行中` → `已完成`，行尾备注追加 `；W12 UI + 注册 + 文档同步交付（2026-12-05），43+3 单测、真机走查按测试清单执行`。

- [ ] **Step 7: `docs/superpowers/specs/2026-12-05-mock-data-design.md`** 状态行：

```markdown
- 状态：已实现（W11–W12 交付，2026-12-05）
```

- [ ] **Step 8: 提交**

```bash
git add docs/PRD.md CHANGELOG.md README.md docs/测试清单.md docs/发布材料.md docs/迭代计划.md docs/superpowers/specs/2026-12-05-mock-data-design.md
git commit -m "docs: W12 假数据生成交付同步（PRD 4.3.10/CHANGELOG 未发布段/README/测试清单/发布材料/迭代计划）"
```

---

### Task 6: 终验与真机走查交接

**Files:** 无新改动（验证 + 报告）

- [ ] **Step 1: 全量回归**

Run: `npm test`
Expected: 560 passed | 1 skipped（25 文件）

Run: `npm run check`
Expected: 全绿；记录 dist 体积数字（首次计入 mockData）

- [ ] **Step 2: git 梳理**

Run: `git log --oneline 21d619b..HEAD`
Expected: 6 个左右提交（feat×4 + docs×1 + 本批收尾），语义链清晰

- [ ] **Step 3: 输出真机走查交接说明**（给控制器的报告中列明：uTools 开发者工具重载插件后按 `docs/测试清单.md` 假数据生成节逐项走查；发现问题走修复循环）

---

## 自审记录

1. **Spec 覆盖**：spec §3 页面形态（双页签）→ Task 3；§4 表格中省份筛选/IP 开关/新能源开关 → Task 3 条件渲染；§6 批量/导出三格式/免责/历史/类型记忆 → Task 1+3；§8 文件清单 UI 三件（index.vue/注册/plugin.json/icons）→ Task 2–4；文档五件 → Task 5；§9 工作量 1.5d UI + 0.5d 文档 → 六任务规模匹配；W11 终审交接三项 → Task 1（透传测试+加权）+ Task 5（PRD 口径落档）。
2. **占位符扫描**：无 TBD/TODO；README/发布材料/测试清单为「读文件 + 锚点插入」型指令，插入内容全部给定，格式仿既有行由实现者对齐（允许样式微调，内容不得弱化）。
3. **类型一致性**：`exporters.js` 七函数签名与 Task 3 Vue import 一致；`MOCK_DISCLAIMER` 常量名一致；`recordHistory(toolId, input, output)` 与 db.js 契约一致；注册表 `id: 'mock-data'` 在 tools/index.js、plugin.json code、preload 白名单、recordHistory 首参、测试清单标题五处一致。
