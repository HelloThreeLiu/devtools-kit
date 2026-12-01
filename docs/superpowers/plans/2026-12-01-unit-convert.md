# 单位换算（unit-convert）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增「单位换算」工具（R2.9，v1.2.0）：长度 / 面积 / 重量 / 温度 / 数据大小 / 时间六类 50 个单位全量实时互转，零依赖纯本地，不做货币换算。

**Architecture:** 数据表驱动的统一换算引擎（`src/utils/convert/unitConvert.js` 纯函数，线性因子 + 温度仿射函数对）+ 单工具页（类别 `.seg` 页签、源单位 `<select>`、全单位结果 `.kv` 行）。注册走项目唯一扩展点 `src/tools/index.js` + `public/plugin.json`。

**Tech Stack:** Vue 3 `<script setup>`、vitest、零新增依赖。设计文档：`docs/superpowers/specs/2026-12-01-unit-convert-design.md`（口径以此为准）。

**项目既有约定（实现者必读）：**
- 纯函数放 `src/utils/convert/`，单测放 `tests/*.spec.js`（vitest，21 个现役 spec 同模式）；
- 工具组件只写 `tool-body` 内容，头部（历史面板/收藏/Ctrl+Enter 接管）由 `ToolShell.vue` 提供；
- 组件内用 `useHistRecorder` / `useMainResult` / `useReplay` / `consumeEnterPayload` 四件套（见 color / radix 工具）；
- UI class 全部来自 `src/main.css` 设计令牌体系（`.seg` `.block` `.panel` `.kv` 等），新增类必须在本文件 `<style scoped>` 定义（`npm run audit` 的 check-css-classes 会比对）；
- 每个任务结束跑测试并提交；提交信息用中文 conventional 前缀（feat/docs/test）。

---

### Task 1: 换算引擎纯函数（TDD）

**Files:**
- Create: `src/utils/convert/unitConvert.js`
- Test: `tests/unitConvert.spec.js`

- [ ] **Step 1: 写失败测试**

创建 `tests/unitConvert.spec.js`（完整内容）：

```js
import { describe, expect, test } from 'vitest'
import {
  UNIT_CATEGORIES,
  baseUnitOf,
  convert,
  convertAll,
  formatResult,
  parseHistInput,
  parseInput,
  unitOf,
} from '../src/utils/convert/unitConvert.js'

describe('数据表完整性', () => {
  test('六类齐全、类别内 id 不重复、每类恰有一个 factor=1 基准单位', () => {
    expect(UNIT_CATEGORIES.map((c) => c.id)).toEqual(['length', 'area', 'weight', 'temperature', 'data', 'time'])
    for (const c of UNIT_CATEGORIES) {
      const ids = c.units.map((x) => x.id)
      expect(new Set(ids).size).toBe(ids.length)
      const base = c.units.filter((x) => typeof x.factor === 'number' && x.factor === 1)
      expect(base, c.id).toHaveLength(1)
    }
  })

  test('数据大小类含 SI / IEC / bit 三套且标注正确', () => {
    const data = UNIT_CATEGORIES.find((c) => c.id === 'data')
    expect(data.units.find((x) => x.id === 'kb').note).toBe('×1000')
    expect(data.units.find((x) => x.id === 'kib').note).toBe('×1024')
    expect(data.units.find((x) => x.id === 'mbit').note).toBe('bit 倍数')
    expect(data.units).toHaveLength(13)
  })

  test('baseUnitOf / unitOf', () => {
    expect(baseUnitOf('length')).toBe('m')
    expect(baseUnitOf('data')).toBe('b')
    expect(baseUnitOf('temperature')).toBe('c')
    expect(unitOf('data', 'gib').symbol).toBe('GiB')
    expect(() => baseUnitOf('speed')).toThrow(TypeError)
    expect(() => unitOf('length', 'xx')).toThrow(TypeError)
  })
})

describe('输入解析 parseInput', () => {
  test('接受整数 / 小数 / 负数 / 正号 / 科学计数法', () => {
    for (const s of ['1', '-2.5', '.5', '1e6', '-2.5E-3', '0', '+3']) {
      expect(parseInput(s).ok, s).toBe(true)
    }
    expect(parseInput('1e6').value).toBe(1000000)
    expect(parseInput('.5').value).toBe(0.5)
  })

  test('拒绝非数字、0x 字面量、千分位、Infinity 与溢出', () => {
    for (const s of ['abc', '12px', '1,000', '0x10', 'Infinity', 'NaN', '1e400']) {
      expect(parseInput(s).ok, s).toBe(false)
    }
    expect(parseInput('1e400').reason).toBeTruthy()
    expect(parseInput('').empty).toBe(true)
    expect(parseInput('   ').empty).toBe(true)
  })
})

describe('精确换算向量（定义精确值）', () => {
  test('长度', () => {
    expect(convert('length', 1, 'mi', 'm')).toBe(1609.344)
    expect(convert('length', 1, 'yd', 'm')).toBe(0.9144)
    expect(convert('length', 1, 'nmi', 'm')).toBe(1852)
    expect(convert('length', 1, 'in', 'm')).toBe(0.0254)
    expect(convert('length', 1, 'ft', 'in')).toBe(12)
  })

  test('面积（含亩 2000/3）', () => {
    expect(convert('area', 1, 'ha', 'm2')).toBe(10000)
    expect(convert('area', 1, 'mu', 'm2')).toBeCloseTo(2000 / 3, 12)
    expect(convert('area', 1, 'ft2', 'm2')).toBe(0.09290304)
    expect(convert('area', 1, 'in2', 'mm2')).toBeCloseTo(645.16, 10)
  })

  test('重量', () => {
    expect(convert('weight', 1, 'lb', 'kg')).toBe(0.45359237)
    expect(convert('weight', 1, 'oz', 'kg')).toBe(0.028349523125)
    expect(convert('weight', 1, 't', 'kg')).toBe(1000)
    expect(convert('weight', 1, 'lb', 'oz')).toBe(16)
  })

  test('数据大小：双标准与 bit 倍数', () => {
    expect(convert('data', 1, 'gib', 'b')).toBe(1073741824)
    expect(convert('data', 1, 'gb', 'b')).toBe(1e9)
    expect(convert('data', 1, 'bit', 'b')).toBe(0.125)
    expect(convert('data', 1, 'mbit', 'b')).toBe(125000)
    expect(convert('data', 8, 'bit', 'b')).toBe(1)
    expect(convert('data', 1, 'kib', 'kb')).toBeCloseTo(1.024, 12)
  })

  test('温度（仿射精确）', () => {
    expect(convert('temperature', -40, 'c', 'f')).toBe(-40)
    expect(convert('temperature', 100, 'c', 'f')).toBeCloseTo(212, 10)
    expect(convert('temperature', 37, 'c', 'f')).toBeCloseTo(98.6, 10)
    expect(convert('temperature', 0, 'c', 'k')).toBe(273.15)
    expect(convert('temperature', 32, 'f', 'c')).toBe(0)
    expect(convert('temperature', 0, 'k', 'c')).toBe(-273.15)
  })

  test('时间', () => {
    expect(convert('time', 1, 'h', 's')).toBe(3600)
    expect(convert('time', 1, 'week', 's')).toBe(604800)
    expect(convert('time', 1, 'd', 'min')).toBe(1440)
  })
})

describe('往返一致性', () => {
  test('每类抽样值 a→b→a 回到原值（全部单位两两组合）', () => {
    const cases = [
      ['length', 123.456],
      ['area', 7.5],
      ['weight', 0.123],
      ['temperature', -17.25],
      ['data', 987654321],
      ['time', 42],
    ]
    for (const [cat, v] of cases) {
      const { units } = UNIT_CATEGORIES.find((c) => c.id === cat)
      for (const a of units) {
        for (const b of units) {
          const back = convert(cat, convert(cat, v, a.id, b.id), b.id, a.id)
          expect(back).toBeCloseTo(v, 8)
        }
      }
    }
  })
})

describe('convertAll', () => {
  test('含源单位行并标注 isSource', () => {
    const rows = convertAll('length', 1, 'm')
    expect(rows).toHaveLength(12)
    const src = rows.find((r) => r.isSource)
    expect(src.id).toBe('m')
    expect(src.value).toBe(1)
  })

  test('按 |value| 升序排列', () => {
    const vals = convertAll('length', 2, 'km').map((r) => Math.abs(r.value))
    expect([...vals].sort((a, b) => a - b)).toEqual(vals)
  })

  test('数据大小双标准并存且值不同', () => {
    const rows = convertAll('data', 1, 'b')
    const kb = rows.find((r) => r.id === 'kb')
    const kib = rows.find((r) => r.id === 'kib')
    expect(kb.value).toBe(0.001)
    expect(kib.value).toBeCloseTo(1 / 1024, 12)
    expect(kb.value).not.toBe(kib.value)
  })

  test('非法入参抛 TypeError', () => {
    expect(() => convert('speed', 1, 'a', 'b')).toThrow(TypeError)
    expect(() => convert('length', 1, 'xx', 'm')).toThrow(TypeError)
    expect(() => convert('length', NaN, 'm', 'km')).toThrow(TypeError)
    expect(() => convertAll('length', 1, 'xx')).toThrow(TypeError)
  })
})

describe('formatResult（设计 §5）', () => {
  test('12 位有效数字、去尾零、整数无小数点', () => {
    expect(formatResult(1609.344)).toBe('1609.344')
    expect(formatResult(1 / 3)).toBe('0.333333333333')
    expect(formatResult(2)).toBe('2')
    expect(formatResult(0.001)).toBe('0.001')
    expect(formatResult(0)).toBe('0')
    expect(formatResult(-40)).toBe('-40')
    expect(formatResult(123456789012)).toBe('123456789012')
  })

  test('科学计数法阈值（≥1e15 或 <1e-9）', () => {
    expect(formatResult(1.5e18)).toBe('1.5e+18')
    expect(formatResult(3.2e-12)).toBe('3.2e-12')
    expect(formatResult(-3.2e-12)).toBe('-3.2e-12')
    expect(formatResult(1e15)).toBe('1e+15')
    expect(formatResult(999999999999999)).toBe('1000000000000000')
    expect(formatResult(1e-9)).toBe('1e-9')
    expect(formatResult(1e-10)).toBe('1e-10')
  })
})

describe('parseHistInput（历史串「数值 [单位符号]」）', () => {
  test('数值 + 符号（符号或 id 均可）', () => {
    expect(parseHistInput('1 mi', 'length')).toEqual({ value: 1, unitId: 'mi' })
    expect(parseHistInput('-2.5 °C', 'temperature')).toEqual({ value: -2.5, unitId: 'c' })
    expect(parseHistInput('1e3 GiB', 'data')).toEqual({ value: 1000, unitId: 'gib' })
    expect(parseHistInput('3 m2', 'area')).toEqual({ value: 3, unitId: 'm2' })
  })

  test('仅数值 → unitId 为 null', () => {
    expect(parseHistInput('42', 'length')).toEqual({ value: 42, unitId: null })
  })

  test('符号不在本类别 → unitId 为 null（回退当前选择）', () => {
    expect(parseHistInput('1 mi', 'data')).toEqual({ value: 1, unitId: null })
  })

  test('空串 / 非法串返回 null', () => {
    expect(parseHistInput('', 'length')).toBeNull()
    expect(parseHistInput('abc', 'length')).toBeNull()
    expect(parseHistInput('abc def', 'length')).toBeNull()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/unitConvert.spec.js`
Expected: FAIL，报错「Cannot find module '../src/utils/convert/unitConvert.js'」。

- [ ] **Step 3: 实现引擎**

创建 `src/utils/convert/unitConvert.js`（完整内容）：

```js
/**
 * 单位换算引擎（PRD 4.6.2 / R2.9）
 * 六类数据表驱动：长度 / 面积 / 重量 / 温度 / 数据大小 / 时间，共 50 单位。
 * · 线性单位：factor = 该单位 1 个折合基准单位的倍数（乘以 factor → 基准值）
 * · 温度仿射特例：{ toBase, fromBase } 精确函数对（°F / K），°C 为恒等线性
 * · 数据大小双标准并存：SI ×1000 / IEC ×1024 / bit 倍数（note 字段用于界面标注）
 * 纯函数、零依赖；新增类别只需向 UNIT_CATEGORIES 追加一份数据表。
 * 设计文档：docs/superpowers/specs/2026-12-01-unit-convert-design.md
 */

/** 线性单位：1 个该单位 = factor 个基准单位 */
const u = (id, name, symbol, factor, note = '') => ({ id, name, symbol, factor, note })

/** 仿射单位（温度）：toBase/fromBase 为精确函数 */
const au = (id, name, symbol, toBase, fromBase, note = '') => ({ id, name, symbol, toBase, fromBase, note })

export const UNIT_CATEGORIES = [
  {
    id: 'length',
    name: '长度',
    units: [
      u('nm', '纳米', 'nm', 1e-9),
      u('um', '微米', 'μm', 1e-6),
      u('mm', '毫米', 'mm', 0.001),
      u('cm', '厘米', 'cm', 0.01),
      u('dm', '分米', 'dm', 0.1),
      u('m', '米', 'm', 1),
      u('km', '千米', 'km', 1000),
      u('in', '英寸', 'in', 0.0254),
      u('ft', '英尺', 'ft', 0.3048),
      u('yd', '码', 'yd', 0.9144),
      u('mi', '英里', 'mi', 1609.344),
      u('nmi', '海里', 'nmi', 1852),
    ],
  },
  {
    id: 'area',
    name: '面积',
    units: [
      u('mm2', '平方毫米', 'mm²', 1e-6),
      u('cm2', '平方厘米', 'cm²', 1e-4),
      u('m2', '平方米', 'm²', 1),
      u('ha', '公顷', 'ha', 1e4),
      u('km2', '平方千米', 'km²', 1e6),
      u('mu', '亩', '亩', 2000 / 3),
      u('ft2', '平方英尺', 'ft²', 0.09290304),
      u('in2', '平方英寸', 'in²', 0.00064516),
    ],
  },
  {
    id: 'weight',
    name: '重量',
    units: [
      u('mg', '毫克', 'mg', 1e-6),
      u('g', '克', 'g', 0.001),
      u('kg', '千克', 'kg', 1),
      u('t', '吨', 't', 1000),
      u('oz', '盎司', 'oz', 0.028349523125),
      u('lb', '磅', 'lb', 0.45359237),
    ],
  },
  {
    id: 'temperature',
    name: '温度',
    units: [
      u('c', '摄氏度', '°C', 1),
      au('f', '华氏度', '°F', (v) => ((v - 32) * 5) / 9, (v) => (v * 9) / 5 + 32),
      au('k', '开尔文', 'K', (v) => v - 273.15, (v) => v + 273.15),
    ],
  },
  {
    id: 'data',
    name: '数据大小',
    units: [
      u('bit', '比特', 'bit', 0.125),
      u('b', '字节', 'B', 1),
      u('kbit', '千比特', 'Kb', 125, 'bit 倍数'),
      u('mbit', '兆比特', 'Mb', 125000, 'bit 倍数'),
      u('gbit', '吉比特', 'Gb', 125000000, 'bit 倍数'),
      u('kb', '千字节', 'kB', 1e3, '×1000'),
      u('mb', '兆字节', 'MB', 1e6, '×1000'),
      u('gb', '吉字节', 'GB', 1e9, '×1000'),
      u('tb', '太字节', 'TB', 1e12, '×1000'),
      u('kib', '二进制千字节', 'KiB', 1024, '×1024'),
      u('mib', '二进制兆字节', 'MiB', 1048576, '×1024'),
      u('gib', '二进制吉字节', 'GiB', 1073741824, '×1024'),
      u('tib', '二进制太字节', 'TiB', 1099511627776, '×1024'),
    ],
  },
  {
    id: 'time',
    name: '时间',
    units: [
      u('ns', '纳秒', 'ns', 1e-9),
      u('us', '微秒', 'μs', 1e-6),
      u('ms', '毫秒', 'ms', 0.001),
      u('s', '秒', 's', 1),
      u('min', '分钟', 'min', 60),
      u('h', '小时', 'h', 3600),
      u('d', '天', 'd', 86400),
      u('week', '周', 'week', 604800),
    ],
  },
]

const catById = new Map(UNIT_CATEGORIES.map((c) => [c.id, c]))

/** 按类别 id 取类别定义；未知抛 TypeError（编程错误，与用户输入错误区分） */
export function categoryOf(catId) {
  const c = catById.get(catId)
  if (!c) throw new TypeError(`未知单位类别：${catId}`)
  return c
}

/** 类别内按单位 id 查单位；未知抛 TypeError */
export function unitOf(catId, unitId) {
  const unit = categoryOf(catId).units.find((x) => x.id === unitId)
  if (!unit) throw new TypeError(`类别 ${catId} 中未知单位：${unitId}`)
  return unit
}

/** 类别默认源单位（= 基准单位；温度为 °C，数据大小为 B） */
export function baseUnitOf(catId) {
  return unitOf(catId, categoryOf(catId).units.find((x) => x.factor === 1).id)
}

/* ---------- 输入解析 ---------- */

// 严格十进制数：整数 / 小数 / 正负号 / 科学计数法；拒绝 0x、千分位、Infinity 等
const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/

/**
 * 解析用户数值输入
 * @returns {{ ok:true, value:number } | { ok:false, reason:string } | { ok:false, empty:true }}
 */
export function parseInput(str) {
  const s = String(str ?? '').trim()
  if (!s) return { ok: false, empty: true }
  if (!NUM_RE.test(s)) return { ok: false, reason: '请输入数字，支持小数 / 负数 / 科学计数法（如 1e6）' }
  const value = Number(s)
  if (!Number.isFinite(value)) return { ok: false, reason: '数值超出可表示范围' }
  return { ok: true, value }
}

/* ---------- 换算 ---------- */

const toBase = (unit, v) => (typeof unit.factor === 'number' ? v * unit.factor : unit.toBase(v))
const fromBase = (unit, v) => (typeof unit.factor === 'number' ? v / unit.factor : unit.fromBase(v))

/** 单点换算：value 个 fromUnit = ? 个 toUnit（value 必须为有限数字） */
export function convert(catId, value, fromId, toId) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`value 必须为有限数字：${value}`)
  }
  return fromBase(unitOf(catId, toId), toBase(unitOf(catId, fromId), value))
}

/**
 * 全单位换算：含源单位自身行（isSource 标注），按 |value| 升序
 * @returns {Array<{ id:string, name:string, symbol:string, note:string, value:number, isSource:boolean }>}
 */
export function convertAll(catId, value, fromId) {
  const cat = categoryOf(catId)
  const baseValue = toBase(unitOf(catId, fromId), value)
  return cat.units
    .map((x) => ({
      id: x.id,
      name: x.name,
      symbol: x.symbol,
      note: x.note || '',
      value: fromBase(x, baseValue),
      isSource: x.id === fromId,
    }))
    .sort((a, b) => Math.abs(a.value) - Math.abs(b.value))
}

/* ---------- 格式化（设计 §5） ---------- */

/**
 * 智能格式化：12 位有效数字去尾零；|n| ≥ 1e15 或 0 < |n| < 1e-9 转科学计数法
 * 指数符号跟随 JS 原生（e+18 / e-12）。
 */
export function formatResult(n) {
  if (!Number.isFinite(n)) return String(n)
  if (n === 0) return '0'
  const abs = Math.abs(n)
  if (abs >= 1e15 || abs < 1e-9) {
    const [m, e] = n.toExponential(11).split('e')
    const mant = m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m
    return `${mant}e${e}`
  }
  return String(Number(n.toPrecision(12)))
}

/* ---------- 历史串解析（「数值 [单位符号]」，历史记录 / 回填共用） ---------- */

/**
 * 解析历史记录输入串；符号或 id 在指定类别内匹配，匹配不到回退 unitId=null
 * @returns {{ value:number, unitId:string|null } | null}
 */
export function parseHistInput(str, catId) {
  const s = String(str ?? '').trim()
  if (!s) return null
  const whole = parseInput(s)
  if (whole.ok) return { value: whole.value, unitId: null }
  const m = s.match(/^(.+?)\s+(\S+)$/)
  if (!m) return null
  const p = parseInput(m[1])
  if (!p.ok) return null
  const hit = categoryOf(catId).units.find((x) => x.symbol === m[2] || x.id === m[2])
  return { value: p.value, unitId: hit ? hit.id : null }
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run tests/unitConvert.spec.js`
Expected: PASS，全部 describe 通过（约 40+ 断言）。

再跑全量确认无回归：

Run: `npm test`
Expected: PASS（既有 290+ 用例 + 新增）。

- [ ] **Step 5: 提交**

```bash
git add src/utils/convert/unitConvert.js tests/unitConvert.spec.js
git commit -m "feat(unit-convert): 单位换算引擎纯函数（六类 50 单位，双标准/仿射温度/智能格式化）"
```

---

### Task 2: 工具页 UI（未注册，先立组件）

**Files:**
- Create: `src/tools/unit-convert/index.vue`

前置：Task 1 已合入。本任务只建组件不注册（`tools/index.js` 尚未 import，`npm run build` 不会打包它），用 `npm run audit` 校验 class 合规。

- [ ] **Step 1: 创建组件**

创建 `src/tools/unit-convert/index.vue`（完整内容）：

```vue
<script setup>
/**
 * 单位换算（PRD 4.6.2 / R2.9）
 * 六类单位：长度 / 面积 / 重量 / 温度 / 数据大小 / 时间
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

/** 源单位下拉项与结果行名称：符号 + 进制标注（数据大小双标准，设计 §3.5） */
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
    <div class="block">
      <div class="seg" role="group" aria-label="单位类别">
        <button v-for="c in UNIT_CATEGORIES" :key="c.id" type="button" :aria-pressed="cat === c.id" @click="cat = c.id">
          {{ c.name }}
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
```

- [ ] **Step 2: 校验 class 与静态检查**

Run: `npm run audit`
Expected: 全部通过（check-imports / check-payload-hooks / check-css-classes / check-match-regex 无缺失类名报错；`.unit-select` `.kv--click` `.kv--src` 已在 scoped style 定义）。

- [ ] **Step 3: 提交**

```bash
git add src/tools/unit-convert/index.vue
git commit -m "feat(unit-convert): 工具页 UI（类别页签 + 全单位实时结果 + 行点击反向）"
```

---

### Task 3: 图标 + 注册 + plugin.json 直达

**Files:**
- Modify: `src/icons.js`（ICONS 对象内追加一项）
- Modify: `src/tools/index.js`（import 区 + tools 数组末尾）
- Modify: `public/plugin.json`（features 数组末尾追加）

- [ ] **Step 1: icons.js 追加 ruler 图标**

在 `src/icons.js` 的 `ICONS` 对象中（`key:` 一行之后）追加（24×24、stroke 2、currentColor，与现有风格一致）：

```js
  ruler: '<path d="M3.2 16.4 16.4 3.2l4.4 4.4L7.6 20.8z"/><path d="m7.9 8.6 2 2M11.4 5.1l2 2M4.4 12.1l2 2"/>',
```

- [ ] **Step 2: tools/index.js 注册**

2a. import 区（`import ColorTool from './color/index.vue'` 之后）追加：

```js
import UnitConvertTool from './unit-convert/index.vue'
```

2b. `tools` 数组末尾（color 条目之后）追加：

```js
  {
    id: 'unit-convert',
    code: 'unit-convert',
    name: '单位换算',
    description: '长度 / 面积 / 重量 / 温度 / 数据大小 / 时间单位互转',
    icon: 'ruler',
    category: 'design',
    priority: 'P1',
    cmds: ['单位换算', '长度换算', '存储单位换算', 'unit-convert'],
    keywords: '面积 重量 温度 字节 kb mb gb 数据大小 温度转换 时分秒 gib mib',
    component: UnitConvertTool,
  },
```

- [ ] **Step 3: plugin.json 追加 feature**

`features` 数组末尾（最后一个 feature 对象之后）追加（cmds 4 条 ≤ 5，validate-plugin 有硬校验；不做 regex 直达——无「粘贴即可判定单位」的通用形态，易误触发）：

```json
    {
      "code": "unit-convert",
      "description": "单位换算：长度/面积/重量/温度/数据大小/时间",
      "cmds": ["单位换算", "长度换算", "存储单位换算", "unit-convert"]
    }
```

（注意前一个对象结尾的逗号；JSON 合法性由 validate-plugin 校验。）

- [ ] **Step 4: 校验注册合规 + 构建**

Run: `node scripts/validate-plugin.mjs && npm run audit && npm run build`
Expected: 三者全部通过；构建产物包含 unit-convert 页面，无 import 报错。

- [ ] **Step 5: 冒烟验证（浏览器调试模式）**

Run: `npm run dev`（后台），浏览器打开 `http://localhost:5173`：
1. 主界面「设计辅助」页签出现「单位换算」；
2. 打开工具：默认长度类、源单位 m，输入 `1` → 全部 12 单位结果按数量级排列；
3. 输入 `abc` → 内联报错；输入 `-40` 切温度类 °C → °F 行为 `-40`；
4. 切「数据大小」类 → 数值 `-40` 保留、源单位回落 B；选 KiB → GB 行约 `-4.086e-11`（反向小数，格式化正常）；
5. 点击「千米」结果行 → 源单位变 km、数值回填；
6. Ctrl+Enter → toast 提示复制成功。

验证后停掉 dev 进程。

- [ ] **Step 6: 提交**

```bash
git add src/icons.js src/tools/index.js public/plugin.json
git commit -m "feat(unit-convert): 注册工具与 uTools 直达指令（ruler 图标 + plugin.json feature）"
```

---

### Task 4: 文档同步（四份）

**Files:**
- Modify: `docs/PRD.md`
- Modify: `docs/迭代计划.md`
- Modify: `CHANGELOG.md`
- Modify: `docs/测试清单.md`

- [ ] **Step 1: PRD.md 四处修改**

1a. 修订记录表（v1.1 行之后）追加一行：

```markdown
| v1.2 | 2026-12-01 | GLM（AI 协作） | §4.6.2 单位换算由 P2 预留转正为 v1.2 R2.9（六类：长度/面积/重量/温度/数据大小/时间）；明确不做货币换算（需联网汇率，违背本地离线约束）；工具数 18 → 19 |
```

1b. §4.1 功能架构（设计辅助分支）：

oldString:
```markdown
│   └── 单位换算（P2）
```
newString:
```markdown
│   └── 单位换算：长度/面积/重量/温度/数据大小/时间（P1，v1.2 R2.9）
```

1c. §4.6.2 整节替换：

oldString:
```markdown
#### 4.6.2 单位换算（P2，本期仅预留）

长度、重量、温度、数据大小等常用单位换算。本期不做实现。
```
newString:
```markdown
#### 4.6.2 单位换算（P1，v1.2 R2.9）

**用户故事**：作为开发者，我想要在常用单位之间快速互转（长度、面积、重量、温度、文件大小、时间），以便写代码、读文档、估成本时不必临时查换算表。

**功能要求**：

- 六类共 50 个单位：长度 12、面积 8、重量 6、温度 3、数据大小 13、时间 8；
- 交互：类别页签 → 输入数值 + 源单位 → 实时输出本类全部单位结果（按数量级排序），点击结果行反向换算；
- 数据大小双标准并存：SI（kB/MB/GB/TB，×1000）、IEC（KiB/MiB/GiB/TiB，×1024）与 bit 倍数（Kb/Mb/Gb），名称标注进制；
- 温度 °C / °F / K 精确仿射换算；输入支持小数、负数、科学计数法；结果 12 位有效数字，极大/极小转科学计数法；
- 纯本地零依赖；**不做货币换算**（需联网更新汇率，违背本项目本地离线约束）。

**验收标准**：1 mi = 1609.344 m；1 GiB = 1073741824 B；1 GB = 10⁹ B；1 亩 = 2000/3 m²；-40 °C = -40 °F；任意两单位往返换算回到原值（浮点容差内）；非法输入内联报错。设计详见 [superpowers/specs/2026-12-01-unit-convert-design.md](./superpowers/specs/2026-12-01-unit-convert-design.md)。
```

1d. §8.2 本期范围外：

oldString:
```markdown
- P2 工具实现（图片 Base64、文本 Diff、单位换算）；
```
newString:
```markdown
- P2 工具实现（图片 Base64 已随 v1.1 交付、单位换算已随 v1.2 转正 R2.9，剩余文本 Diff）；
```

- [ ] **Step 2: 迭代计划.md 六处修改**

2a. §1 修订记录（v1.2 行之后）追加：

```markdown
| v1.3 | 2026-12-01 | 产品决策：单位换算提前立项为 R2.9 并入 v1.2.0（占用 AES 提前交付腾出的 W8 空档，≈3.5d）；观察池 F13b 随之并入落地；设计见 docs/superpowers/specs/2026-12-01-unit-convert-design.md |
```

2b. §2 版本总览 v1.2.0 行整体替换：

oldString:
```markdown
| **v1.2.0** | 生成类增强 + 加密模块（上） | 哈希增强、JWT 解码、Cron 表达式解析、AES 加解密、UUID v7/ULID、进制增强 | ≈ 17.5 人日 / 5 周 | 2027-01-11 ~ 02-12 | 2027-02-15 提审 | AES 已提前交付（2026-11-28）；剩余 5 项未开始 |
```
newString:
```markdown
| **v1.2.0** | 生成类增强 + 加密模块（上） | 哈希增强、JWT 解码、Cron 表达式解析、AES 加解密、UUID v7/ULID、进制增强、单位换算（R2.9） | ≈ 21 人日 / 5 周 | 2027-01-11 ~ 02-12 | 2027-02-15 提审 | AES 已提前交付（2026-11-28）；R2.9 已立项并入；剩余 6 项未开始 |
```

2c. §2 版本总览 v1.4+ 行（观察池清单移除单位换算）：

oldString:
```markdown
| **v1.4+** | 观察池（按热度滚动） | Base58、时区切换、本月第几周、单位换算、~~超级面板入口~~（已取消） | — | — | — | 观察 |
```
newString:
```markdown
| **v1.4+** | 观察池（按热度滚动） | Base58、时区切换、本月第几周、~~超级面板入口~~（已取消） | — | — | — | 观察（单位换算已提前至 v1.2 R2.9） |
```

2d. §4 开头版本主题与需求清单：

oldString:
```markdown
**版本主题**：生成类工具对齐新标准（UUID v7、进制小数），落地加密模块第一弹（AES）与轻量解析工具（JWT/Cron）。
```
newString:
```markdown
**版本主题**：生成类工具对齐新标准（UUID v7、进制小数），落地加密模块第一弹（AES）与轻量解析工具（JWT/Cron），补齐常用单位换算（R2.9）。
```

需求清单表（R2.2 行之后）追加：

```markdown
| R2.9 | 单位换算（长度/面积/重量/温度/数据大小/时间） | 产品决策（2026-12-01） | M ≈ 3.5d | 数据大小 1000/1024 双标准（F13b 并入）；不做货币（联网汇率违背本地约束）；设计见 docs/superpowers/specs/2026-12-01-unit-convert-design.md |
```

合计行替换：

oldString:
```markdown
合计 ≈ 17.5 人日（5 周窗口 25 人日，含春节假期缓冲）。
```
newString:
```markdown
合计 ≈ 21 人日（5 周窗口 25 人日，含春节假期缓冲）。
```

2e. §4.2 周排期 W8 行替换（AES 空档由 R2.9 递补）：

oldString:
```markdown
| W8 | 01-25 ~ 01-29 | R2.5 AES 加解密（生成密钥 / 加密 / 解密） | AES 模块可用 |
```
newString:
```markdown
| W8 | 01-25 ~ 01-29 | R2.9 单位换算（R2.5 AES 已于 2026-11-28 提前交付，空档递补） | 单位换算工具可用 |
```

2f. §6 观察池 F13b 行划线关闭：

oldString:
```markdown
| F13b | 文件大小单位换算 | 1 | 随 PRD 4.6.2 单位换算立项 | 1000/1024 双标准 |
```
newString:
```markdown
| ~~F13b~~ | ~~文件大小单位换算~~ | — | 已随 R2.9 立项落地（2026-12-01） | 1000/1024 双标准并入 R2.9 数据大小类 |
```

2g. §10 状态表 F13b 行替换 + R2.9 新行（R2.2 行之后、R2.8 行之前）：

oldString:
```markdown
| F13b | 文件大小单位换算 | v1.4+ | — | 观察 | 随单位换算立项 |
```
newString:
```markdown
| F13b | ~~文件大小单位换算~~ | v1.2.0 | — | 已并入 | 随 R2.9 数据大小类落地（2026-12-01） |
| R2.9 | 单位换算（长度/面积/重量/温度/数据大小/时间） | v1.2.0 | 3.5d | 未开始 | 2026-12-01 立项；SI/IEC 双标准 + bit 倍数；温度仿射精确换算 |
```

- [ ] **Step 3: CHANGELOG.md 新增 1.2.0 未发布段**

在第 10 行（「## [1.1.1] - 2026-11-30」之前、发布节奏说明之后）插入：

```markdown
## [1.2.0] - 未发布

### 新增

- 新工具「单位换算」（R2.9）：长度 / 面积 / 重量 / 温度 / 数据大小 / 时间六类 50 个常用单位
  实时互转——输入数值与源单位，即得本类全部单位结果（按数量级排序），点击结果行反向换算；
- 数据大小双标准并存：SI（kB/MB/GB/TB，×1000）、IEC（KiB/MiB/GiB/TiB，×1024）与 bit 倍数
  （Kb/Mb/Gb），名称标注进制；温度 °C / °F / K 精确仿射换算；结果 12 位有效数字，
  极大/极小转科学计数法；纯本地零依赖，不做货币换算。
```

- [ ] **Step 4: 测试清单.md 追加走查章节**

文件末尾（§5 之后）追加：

```markdown
---

## 6. v1.2.0 新增功能真机走查清单

> 随 v1.2 批次交付时执行；基础项（§1 通用规范 / §4 匹配指令）回归不变。

### 6.1 单位换算（R2.9）

| # | 项 | 操作与预期 |
| --- | --- | --- |
| 6.1.1 | 六类切换 | 类别页签切换保留输入数值，源单位按类各自记忆回位 |
| 6.1.2 | 全单位实时结果 | 1 mi → mi 行标注源单位、全部 12 单位结果即时按数量级排列 |
| 6.1.3 | 双标准并存 | 数据大小：1 B → kB 行 0.001（×1000）与 KiB 行 0.0009765625（×1024）并存 |
| 6.1.4 | 温度仿射 | -40 °C → °F 行 -40；37 °C → 98.6；0 °C → K 行 273.15 |
| 6.1.5 | 点击反向 | 点击任意结果行：该单位变源单位、换算值回填输入框 |
| 6.1.6 | 非法输入 | abc / 1,000 / 0x10 → 内联报错不崩溃；清空 → 空态占位 |
| 6.1.7 | Ctrl+Enter | 复制全部结果多行文本，粘贴记事本逐行含「数值 单位」 |
| 6.1.8 | 历史回填 | 历史记录形如「1 mi」；点击回填数值与单位 |
| 6.1.9 | 直达指令 | uTools 输入「单位换算」「长度换算」「存储单位换算」可直达 |
| 6.1.10 | 三平台冒烟 | uTools Windows / macOS + 浏览器调试各过一遍 6.1.1–6.1.8 |

**验收标准**：上述全部通过；单测 `tests/unitConvert.spec.js` 全绿。
```

- [ ] **Step 5: 提交**

```bash
git add docs/PRD.md docs/迭代计划.md CHANGELOG.md docs/测试清单.md
git commit -m "docs: 单位换算转正同步（PRD 4.6.2 / 迭代计划 R2.9 / CHANGELOG / 测试清单）"
```

---

### Task 5: 全量验证与状态收尾

**Files:**
- Modify: `docs/迭代计划.md`（§10 R2.9 状态翻转）

- [ ] **Step 1: 全量门禁**

Run: `npm run check`
Expected: validate-plugin + audit + build + check-dist 全部通过。

Run: `npm test`
Expected: 全部 PASS（含新增 unitConvert spec）。

- [ ] **Step 2: 包体积核对（dist ≤ 10 MB 约束）**

Run: `node scripts/check-dist.mjs`
（已含于 `npm run check`；确认体积余量无异常，单位换算为纯数据表+组件，增量应在 KB 级。）

- [ ] **Step 3: 状态翻转**

迭代计划.md §10：

oldString:
```markdown
| R2.9 | 单位换算（长度/面积/重量/温度/数据大小/时间） | v1.2.0 | 3.5d | 未开始 | 2026-12-01 立项；SI/IEC 双标准 + bit 倍数；温度仿射精确换算 |
```
newString:
```markdown
| R2.9 | 单位换算（长度/面积/重量/温度/数据大小/时间） | v1.2.0 | 3.5d | 已完成 | 2026-12-01 提前交付；六类 50 单位，SI/IEC 双标准 + bit 倍数，温度仿射精确；随 v1.2.0 批次发版 |
```

- [ ] **Step 4: 提交**

```bash
git add docs/迭代计划.md
git commit -m "docs: R2.9 单位换算标记已完成（引擎/UI/注册/文档全绿）"
```

---

## Self-Review 记录

1. **Spec 覆盖**：§3 数据表（Task 1 全量数据 + 完整性测试）；§4 引擎 API（Task 1，含 parseHistInput）；§5 格式化（Task 1 formatResult + 阈值测试）；§6 UI（Task 2：类别记忆/行反向/双标准标注/历史/Ctrl+Enter/空态/等宽由 .kv .v 既有样式承接）；§7 注册（Task 3：icons/index.js/plugin.json/不做 regex 的理由落档）；§8 测试（Task 1 向量 + Task 2 冒烟 + Task 4 走查清单）；§9 文档（Task 4 四份 + Task 5 状态翻转）；§10 排期（迭代计划 W8 递补）。无缺口。
2. **占位符扫描**：无 TBD/TODO；所有代码步骤给全文，文档步骤给精确 oldString/newString。
3. **命名一致性**：`parseInput` / `convert` / `convertAll` / `formatResult` / `parseHistInput` / `UNIT_CATEGORIES` / `baseUnitOf` / `unitOf` 在 Task 1 定义与 Task 2 import 完全一致；组件内 `unitLabel` 单点定义复用；`kv--click`、`kv--src`、`unit-select` 在 scoped style 定义，可通过 check-css-classes。
