/**
 * 单位换算引擎（PRD 4.6.2 / R2.9）
 * 六类数据表驱动：长度 / 面积 / 重量 / 温度 / 数据大小 / 时间，共 50 单位。
 * · 线性单位：因子以十进制精确分数（BigInt）承载，换算全程有理运算、仅末次舍入，
 *   精确定义值（如 1 ft = 12 in、1 lb = 16 oz）严格无损
 * · 温度仿射特例：{ toBase, fromBase } 仿射函数对（浮点，°F / K），°C 为恒等线性
 * · 数据大小双标准并存：SI ×1000 / IEC ×1024 / bit 倍数（note 字段用于界面标注）
 * 纯函数、零依赖；新增类别只需向 UNIT_CATEGORIES 追加一份数据表。
 * 设计文档：docs/superpowers/specs/2026-12-01-unit-convert-design.md
 */

/* ---------- 精确有理运算（线性换算零累积误差） ---------- */

/** 线性单位精确因子：十进制分数 n/d（BigInt）。0.3048 等十进制定义值在二进制浮点中不可精确承载，须走有理数 */
const frac = (n, d = 1) => ({ n: BigInt(n), d: BigInt(d) })

// 双精度 ↔ 位视图：提取任意有限数的精确二进制有理表示
const f64 = new Float64Array(1)
const bits64 = new BigUint64Array(f64.buffer)

/** 有限数 v 的精确有理值 { n, d }（IEEE754 分解 v = m × 2^e） */
function exactRational(v) {
  if (v === 0) return { n: 0n, d: 1n }
  f64[0] = v
  const bits = bits64[0]
  const rawExp = Number((bits >> 52n) & 0x7ffn)
  const mant = (bits & 0xfffffffffffffn) | (rawExp ? 1n << 52n : 0n)
  // 规格化数 v = m×2^(rawExp−1075)（1023 偏置 + 52 尾数位）；次正规数从 2^-1074（1023 偏置 + 51）起
  const e = rawExp ? rawExp - 1075 : -1074
  return {
    n: (bits >> 63n ? -1n : 1n) * (e > 0 ? mant << BigInt(e) : mant),
    d: e > 0 ? 1n : 1n << BigInt(-e),
  }
}

/** 精确分数 n/d → 最接近的双精度数（整商时严格精确；带余时误差 ≤ ~1 ulp） */
function divRound(n, d) {
  const q = n / d
  const r = n % d
  if (r === 0n) return Number(q)
  return Number(q) + Number(r) / Number(d)
}

/** 值 × 精确分数 → 精确分数（不提前舍入） */
function mulFrac(v, f) {
  const { n, d } = exactRational(v)
  return { n: n * f.n, d: d * f.d }
}

/** 线性单位：1 个该单位 = factor 个基准单位。factor 为折合基准单位的双精度值（展示 / baseUnitOf 识别 / 浮点路径分派），换算走 frac 精确分数 */
const u = (id, name, symbol, f, note = '') => ({
  id,
  name,
  symbol,
  frac: f,
  factor: Number(f.n) / Number(f.d),
  note,
})

/** 仿射单位（温度）：toBase/fromBase 为仿射函数对（浮点） */
const au = (id, name, symbol, toBase, fromBase, note = '') => ({ id, name, symbol, toBase, fromBase, note })

export const UNIT_CATEGORIES = [
  {
    id: 'length',
    name: '长度',
    units: [
      u('nm', '纳米', 'nm', frac(1, 1e9)),
      u('um', '微米', 'μm', frac(1, 1e6)),
      u('mm', '毫米', 'mm', frac(1, 1e3)),
      u('cm', '厘米', 'cm', frac(1, 100)),
      u('dm', '分米', 'dm', frac(1, 10)),
      u('m', '米', 'm', frac(1)),
      u('km', '千米', 'km', frac(1e3)),
      u('in', '英寸', 'in', frac(254, 1e4)),
      u('ft', '英尺', 'ft', frac(3048, 1e4)),
      u('yd', '码', 'yd', frac(9144, 1e4)),
      u('mi', '英里', 'mi', frac(1609344, 1e3)),
      u('nmi', '海里', 'nmi', frac(1852)),
    ],
  },
  {
    id: 'area',
    name: '面积',
    units: [
      u('mm2', '平方毫米', 'mm²', frac(1, 1e6)),
      u('cm2', '平方厘米', 'cm²', frac(1, 1e4)),
      u('m2', '平方米', 'm²', frac(1)),
      u('ha', '公顷', 'ha', frac(1e4)),
      u('km2', '平方千米', 'km²', frac(1e6)),
      u('mu', '亩', '亩', frac(2000, 3)),
      u('ft2', '平方英尺', 'ft²', frac(9290304, 1e8)),
      u('in2', '平方英寸', 'in²', frac(64516, 1e8)),
    ],
  },
  {
    id: 'weight',
    name: '重量',
    units: [
      u('mg', '毫克', 'mg', frac(1, 1e6)),
      u('g', '克', 'g', frac(1, 1e3)),
      u('kg', '千克', 'kg', frac(1)),
      u('t', '吨', 't', frac(1e3)),
      u('oz', '盎司', 'oz', frac(28349523125, 1e12)),
      u('lb', '磅', 'lb', frac(45359237, 1e8)),
    ],
  },
  {
    id: 'temperature',
    name: '温度',
    units: [
      u('c', '摄氏度', '°C', frac(1)),
      au('f', '华氏度', '°F', (v) => ((v - 32) * 5) / 9, (v) => (v * 9) / 5 + 32),
      au('k', '开尔文', 'K', (v) => v - 273.15, (v) => v + 273.15),
    ],
  },
  {
    /* 数据大小 · 常用口径（默认）：字节系 1024 进位 + 日常标签（Windows 语义，数值等同 IEC）
       真机反馈反-4：日常期望 1 GB = 1024 MB，默认采用本口径；严格场景用 data-si / data-iec。
       仅保留 bit 基础单位——比特倍数（Kb/Mb/Gb）已移入独立的网络速率类别（反-5 拆分） */
    id: 'data',
    name: '数据大小',
    segLabel: '常用（1024）',
    units: [
      u('bit', '比特', 'bit', frac(1, 8)),
      u('b', '字节', 'B', frac(1)),
      u('kb', '千字节', 'KB', frac(1024), '×1024'),
      u('mb', '兆字节', 'MB', frac(1048576), '×1024'),
      u('gb', '吉字节', 'GB', frac(1073741824), '×1024'),
      u('tb', '太字节', 'TB', frac(1099511627776), '×1024'),
    ],
  },
  {
    /* 数据大小 · 十进制口径（SI）：×1000，硬盘标称语义 */
    id: 'data-si',
    name: '数据大小',
    segLabel: '十进制（1000）',
    units: [
      u('bit', '比特', 'bit', frac(1, 8)),
      u('b', '字节', 'B', frac(1)),
      u('kb', '千字节', 'kB', frac(1000), '×1000'),
      u('mb', '兆字节', 'MB', frac(1000000), '×1000'),
      u('gb', '吉字节', 'GB', frac(1000000000), '×1000'),
      u('tb', '太字节', 'TB', frac(1000000000000), '×1000'),
    ],
  },
  {
    /* 数据大小 · IEC 严格口径：×1024 + 二进制标注（KiB/MiB/GiB/TiB，操作系统内存语义） */
    id: 'data-iec',
    name: '数据大小',
    segLabel: 'IEC（1024 严格）',
    units: [
      u('bit', '比特', 'bit', frac(1, 8)),
      u('b', '字节', 'B', frac(1)),
      u('kib', '二进制千字节', 'KiB', frac(1024), '×1024'),
      u('mib', '二进制兆字节', 'MiB', frac(1048576), '×1024'),
      u('gib', '二进制吉字节', 'GiB', frac(1073741824), '×1024'),
      u('tib', '二进制太字节', 'TiB', frac(1099511627776), '×1024'),
    ],
  },
  {
    /* 网络速率（真机反馈反-5 拆分）：独立量纲（数据量 / 时间），与存储容量分离。
       传输率惯例全系 1000 进位（无 1024 制）；比特系与字节系以 8 bit = 1 B 衔接，
       典型场景：100 Mb/s 宽带 → 12.5 MB/s 下载速度 */
    id: 'rate',
    name: '网络速率',
    units: [
      u('bps', '比特/秒', 'bit/s', frac(1)),
      u('kbps', '千比特/秒', 'Kb/s', frac(1000)),
      u('mbps', '兆比特/秒', 'Mb/s', frac(1000000)),
      u('gbps', '吉比特/秒', 'Gb/s', frac(1000000000)),
      u('tbps', '太比特/秒', 'Tb/s', frac(1000000000000)),
      u('Bps', '字节/秒', 'B/s', frac(8)),
      u('KBps', '千字节/秒', 'KB/s', frac(8000)),
      u('MBps', '兆字节/秒', 'MB/s', frac(8000000)),
      u('GBps', '吉字节/秒', 'GB/s', frac(8000000000)),
      u('TBps', '太字节/秒', 'TB/s', frac(8000000000000)),
    ],
  },
  {
    id: 'time',
    name: '时间',
    units: [
      u('ns', '纳秒', 'ns', frac(1, 1e9)),
      u('us', '微秒', 'μs', frac(1, 1e6)),
      u('ms', '毫秒', 'ms', frac(1, 1e3)),
      u('s', '秒', 's', frac(1)),
      u('min', '分钟', 'min', frac(60)),
      u('h', '小时', 'h', frac(3600)),
      u('d', '天', 'd', frac(86400)),
      u('week', '周', 'week', frac(604800)),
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

/** 类别默认源单位 id（= 基准单位 id；温度为 °C，数据大小为 B） */
export function baseUnitOf(catId) {
  return categoryOf(catId).units.find((x) => x.factor === 1).id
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

// 浮点路径仅用于温度类（其线性单位只有恒等 °C，×1 / ÷1 无损）；frac 在则为线性单位，统一分派依据
const toBaseNum = (unit, v) => (unit.frac ? v * unit.factor : unit.toBase(v))
const fromBaseNum = (unit, v) => (unit.frac ? v / unit.factor : unit.fromBase(v))

/** 线性精确换算：value×(nF/dF)÷(nT/dT)，全程有理运算、仅末次舍入 */
function convertExact(value, fromFrac, toFrac) {
  const base = mulFrac(value, fromFrac)
  return divRound(base.n * toFrac.d, base.d * toFrac.n)
}

/** 单点换算：value 个 fromUnit = ? 个 toUnit（value 必须为有限数字） */
export function convert(catId, value, fromId, toId) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`value 必须为有限数字：${value}`)
  }
  const from = unitOf(catId, fromId)
  const to = unitOf(catId, toId)
  return from.frac && to.frac ? convertExact(value, from.frac, to.frac) : fromBaseNum(to, toBaseNum(from, value))
}

/**
 * 全单位换算：含源单位自身行（isSource 标注），按 |value| 升序。
 * 线性类别以精确分数为基准逐行单次舍入；温度类含仿射单位，经基准 °C 浮点中转。
 * @returns {Array<{ id:string, name:string, symbol:string, note:string, value:number, isSource:boolean }>}
 */
export function convertAll(catId, value, fromId) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`value 必须为有限数字：${value}`)
  }
  const cat = categoryOf(catId)
  const from = unitOf(catId, fromId)
  const exact = cat.units.every((x) => x.frac)
  const base = exact ? mulFrac(value, from.frac) : toBaseNum(from, value)
  return cat.units
    .map((x) => ({
      id: x.id,
      name: x.name,
      symbol: x.symbol,
      note: x.note || '',
      value: exact ? divRound(base.n * x.frac.d, base.d * x.frac.n) : fromBaseNum(x, base),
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
