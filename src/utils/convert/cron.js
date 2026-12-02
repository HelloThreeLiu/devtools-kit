/**
 * Cron 表达式解析（R2.7，v1.2.0）——纯 JS 自研解析器，零依赖
 * · 布局按段数：5 段 = 分 时 日 月 周（标准）；6 段 = 秒 分 时 日 月 周；7 段 = +年
 *   （实现计划 docs/superpowers/plans/2026-12-02-w7-cron.md D1）
 * · 模式（mode）只切换语义：
 *   - 标准（vixie）：日与周同时受限取 OR；周编号 0–7（0/7 = 周日）
 *   - Quartz：日/周受限项取 AND；`?` 视为通配；周编号 1–7（1 = 周日、7 = 周六）
 *   - 名称 JAN–DEC / SUN–SAT 双模式通用，内部统一归一为 0 = 周日
 * · 特殊字符首版子集（仅 Quartz 模式、仅日/周字段）：日 L / L-n / LW / nW；周 nL / n#m；
 *   支持逗号混排（如 L,15W）
 * · 语法子集：星号、问号、n、a-b、星号/s、a-b/s、n/s；不支持环绕区间（50-10 报错并建议逗号列举）
 * · 别名：@yearly/@annually/@monthly/@weekly/@daily/@midnight/@hourly；@reboot 显式报错
 * · 报错一律带字段位置：`第 N 字段（字段名）：原因`
 * 设计决策见实现计划 D1–D12。
 */

const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
/** 内部归一编号（0 = 周日）的显示名 */
const DOW_INTERNAL_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const DOW_NAME_TOKENS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

const DEFS = {
  second: { key: 'second', name: '秒', min: 0, max: 59 },
  minute: { key: 'minute', name: '分', min: 0, max: 59 },
  hour: { key: 'hour', name: '时', min: 0, max: 23 },
  dom: { key: 'dom', name: '日', min: 1, max: 31, special: true },
  month: { key: 'month', name: '月', min: 1, max: 12, names: MONTH_NAMES, nameOffset: 1 },
  dow: { key: 'dow', name: '周', min: 0, max: 6, special: true },
  year: { key: 'year', name: '年', min: 1970, max: 2200 },
}

const LAYOUTS = {
  5: ['minute', 'hour', 'dom', 'month', 'dow'],
  6: ['second', 'minute', 'hour', 'dom', 'month', 'dow'],
  7: ['second', 'minute', 'hour', 'dom', 'month', 'dow', 'year'],
}

const ALIASES = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
}

/** 解析中途失败：抛出带标记的对象，parseCron 顶层转换为 { ok:false, error } */
function fail(msg) {
  throw { cronFail: msg }
}

/* ---------- 通用工具 ---------- */

const isName = (t, def) => /^[A-Za-z]{3}$/.test(t) && def.names && def.names.includes(t.toUpperCase())

/** 非 dow 字段的 token 解析：数字或名称 → 数值（已含范围校验） */
function resolveToken(tok, def, prefix) {
  if (/^\d+$/.test(tok)) {
    const n = parseInt(tok, 10)
    if (n < def.min || n > def.max) fail(`${prefix}值 ${n} 超出范围（${def.min}–${def.max}）`)
    return { n, isName: false }
  }
  if (isName(tok, def)) {
    return { n: def.names.indexOf(tok.toUpperCase()) + def.nameOffset, isName: true }
  }
  if (/^[A-Za-z]{3}$/.test(tok)) {
    if (!def.names) fail(`${prefix}字段不支持的名称 «${tok}»（仅月 / 周字段支持名称）`)
    fail(`${prefix}未知的${def.name}名称 «${tok}»（可用：${def.names.join(' ')}）`)
  }
  fail(`${prefix}无法识别的项 «${tok}»`)
}

/** dow 字段 token 解析：编号按模式换算（内部 0 = 周日），名称直接归一 */
function resolveDowToken(tok, mode, prefix) {
  if (/^\d+$/.test(tok)) {
    const n = parseInt(tok, 10)
    if (mode === 'quartz') {
      if (n < 1 || n > 7) fail(`${prefix}值 ${n} 超出范围（1–7，1=周日、7=周六；如需周日可用名称 SUN）`)
      return { n: n - 1, isName: false }
    }
    if (n < 0 || n > 7) fail(`${prefix}值 ${n} 超出范围（0–7，0/7=周日）`)
    return { n: n === 7 ? 0 : n, isName: false }
  }
  if (/^[A-Za-z]{3}$/.test(tok)) {
    const i = DOW_NAME_TOKENS.indexOf(tok.toUpperCase())
    if (i === -1) fail(`${prefix}未知的周名称 «${tok}»（可用：${DOW_NAME_TOKENS.join(' ')}）`)
    return { n: i, isName: true }
  }
  fail(`${prefix}无法识别的项 «${tok}»`)
}

const inRange = (def, v) => v >= def.min && v <= def.max

/* ---------- 单项解析 ---------- */

/**
 * 解析单个逗号分隔项
 * @returns {{ kind:'wild'|'value'|'range'|'step', values:number[], a?:number, b?:number, s?:number, bareStep?:boolean }}
 *          或 { kind:'special', specials:object[] }
 */
function parseItem(item, def, mode, pos) {
  const prefix = `第 ${pos} 字段（${def.name}）：`

  /* --- Quartz 日字段特殊项：L / L-n / LW / nW --- */
  if (def.key === 'dom' && mode === 'quartz') {
    let m
    if ((m = item.match(/^L$/))) return { kind: 'special', specials: [{ type: 'L' }] }
    if ((m = item.match(/^L-(\d+)$/))) {
      const n = parseInt(m[1], 10)
      if (n < 0 || n > 30) fail(`${prefix}偏移量 ${n} 超出范围（0–30）`)
      return { kind: 'special', specials: [{ type: 'lastOffset', n }] }
    }
    if ((m = item.match(/^LW$/))) return { kind: 'special', specials: [{ type: 'LW' }] }
    if ((m = item.match(/^(\d+)W$/))) {
      const n = parseInt(m[1], 10)
      if (!inRange(def, n)) fail(`${prefix}值 ${n} 超出范围（${def.min}–${def.max}）`)
      return { kind: 'special', specials: [{ type: 'nearest', n }] }
    }
    if (/^[LW]/.test(item) && !/^\d+$/.test(item)) {
      fail(`${prefix}无法识别的特殊项 «${item}»（日字段支持：L、L-n、LW、nW）`)
    }
  }

  /* --- Quartz 周字段特殊项：nL / n#m --- */
  if (def.key === 'dow' && mode === 'quartz') {
    let m
    if ((m = item.match(/^(\d+)L$/))) {
      const { n } = resolveDowToken(m[1], mode, prefix)
      return { kind: 'special', specials: [{ type: 'lastDow', dow: n }] }
    }
    if ((m = item.match(/^(\d+)#(\d+)$/))) {
      const { n } = resolveDowToken(m[1], mode, prefix)
      const nth = parseInt(m[2], 10)
      if (nth < 1 || nth > 5) fail(`${prefix}第几个周几 #${nth} 超出范围（1–5）`)
      return { kind: 'special', specials: [{ type: 'nthDow', dow: n, nth }] }
    }
  }

  /* --- 特殊字符的模式归属检查（标准模式出现 L/W/#/ 提示切换）--- */
  if (/^(L|LW|L-\d+|\d+W|\d+L|\d+#\d+)$/.test(item) && mode !== 'quartz') {
    fail(`${prefix}特殊字符 L / W / # 为 Quartz 特有写法（当前标准模式），请切换 Quartz 模式`)
  }

  /* --- 通配 --- */
  if (item === '*') {
    const values = []
    for (let v = def.min; v <= def.max; v++) values.push(v)
    return { kind: 'wild', values }
  }

  /* --- 星号/步进（星号/s）：从字段最小值起步进 --- */
  let wm
  if ((wm = item.match(/^\*\/(\d+)$/))) {
    const s = parseInt(wm[1], 10)
    if (s < 1) fail(`${prefix}步进不能为 0（项 «${item}»）`)
    const values = []
    for (let v = def.min; v <= def.max; v += s) values.push(v)
    return { kind: 'step', values, a: def.min, b: null, s, bareStep: false }
  }

  /* --- ? 通配：仅 Quartz 的日/周字段 --- */
  if (item === '?') {
    if (mode !== 'quartz') fail(`${prefix}«?» 为 Quartz 特有写法（当前标准模式），请切换 Quartz 模式`)
    if (!def.special) fail(`${prefix}«?» 仅支持日 / 周字段`)
    const values = []
    for (let v = def.min; v <= def.max; v++) values.push(v)
    return { kind: 'wild', values }
  }

  /* --- 常规项：n、a-b、星号/s、a-b/s、n/s（名称适用于月/周）--- */
  const m = item.match(/^(\d+|[A-Za-z]{3})(?:-(\d+|[A-Za-z]{3}))?(?:\/(\d+))?$/)
  if (!m) fail(`${prefix}无法识别的项 «${item}»`)

  let a
  let b = null
  let aIsName
  if (def.key === 'dow') {
    const ra = resolveDowToken(m[1], mode, prefix)
    a = ra.n
    aIsName = ra.isName
  } else {
    const ra = resolveToken(m[1], def, prefix)
    a = ra.n
    aIsName = ra.isName
  }

  const step = m[3] !== undefined ? parseInt(m[3], 10) : null
  if (step !== null && step < 1) fail(`${prefix}步进不能为 0（项 «${item}»）`)

  if (m[2] !== undefined) {
    let bTok = m[2]
    let bIsName
    if (def.key === 'dow') {
      const rb = resolveDowToken(bTok, mode, prefix)
      b = rb.n
      bIsName = rb.isName
    } else {
      const rb = resolveToken(bTok, def, prefix)
      b = rb.n
      bIsName = rb.isName
    }
    /* 名称与数字不得混用（MON-3 语义不明） */
    if (aIsName !== bIsName) fail(`${prefix}项 «${item}» 混用了名称与数字，请统一写法`)
  }

  const values = []
  if (step !== null) {
    const end = b !== null ? b : def.max
    if (b !== null && a > b) fail(`${prefix}环绕区间 «${item}» 不支持（起点大于终点），请用逗号列举（如 ${b},${a}）`)
    for (let v = a; v <= end; v += step) values.push(v)
    return { kind: 'step', values, a, b, s: step, bareStep: b === null && m[2] === undefined }
  }
  if (b !== null) {
    if (a > b) fail(`${prefix}环绕区间 «${item}» 不支持（起点大于终点），请用逗号列举（如 ${b},${a}）`)
    for (let v = a; v <= b; v++) values.push(v)
    return { kind: 'range', values, a, b }
  }
  return { kind: 'value', values: [a], a }
}

/* ---------- 字段文本 ---------- */

function fmtVal(def, v) {
  if (def.key === 'month') return `${v} 月`
  if (def.key === 'dow') return DOW_INTERNAL_NAMES[v]
  if (def.key === 'dom') return `${v} 日`
  return String(v)
}

function sampleList(values, cap = 16) {
  const head = values.slice(0, cap).join('、')
  return values.length > cap ? `${head}、…` : head
}

function specialText(sp, def) {
  switch (sp.type) {
    case 'L':
      return def.key === 'dom' ? '每月最后一天' : '每月最后一个周'
    case 'lastOffset':
      return `每月最后一天前 ${sp.n} 天`
    case 'LW':
      return '每月最后一个工作日'
    case 'nearest':
      return `每月最接近 ${sp.n} 日的工作日`
    case 'lastDow':
      return `每月最后一个${DOW_INTERNAL_NAMES[sp.dow]}`
    case 'nthDow':
      return `每月第 ${sp.nth} 个${DOW_INTERNAL_NAMES[sp.dow]}`
    default:
      return '?'
  }
}

function buildFieldText(def, kind, item, values, specials, wildcardSpec) {
  if (kind === 'wild') {
    const base = wildcardSpec === '?' ? '任意值（?）' : '任意值'
    const withCount = values.length ? `（共 ${values.length} 个值${values.length <= 16 ? '：' + sampleList(values) : ''}）` : ''
    if (def.key === 'dow') return `${base}${withCount}；内部编号：${values.map((v) => DOW_INTERNAL_NAMES[v]).join('、')}`
    return base + withCount
  }
  if (kind === 'special') {
    const parts = specials.map((sp) => specialText(sp, def))
    if (values.length) parts.push(`共 ${values.length} 个值：${sampleList(values)}`)
    return parts.join('、')
  }
  let base
  switch (kind) {
    case 'value':
      base = fmtVal(def, item.a)
      break
    case 'range':
      base = `${fmtVal(def, item.a)} 至 ${fmtVal(def, item.b)}`
      break
    case 'step':
      if (item.b !== null && item.b !== undefined) base = `${fmtVal(def, item.a)} 至 ${fmtVal(def, item.b)}、步进 ${item.s}`
      else if (item.bareStep) base = `${fmtVal(def, item.a)} 起、步进 ${item.s}（至 ${def.max}）`
      else base = `每 ${item.s}（从 ${def.min} 起）`
      break
    default:
      base = `共 ${values.length} 个值：${sampleList(values)}`
  }
  if (def.key === 'dow' && kind !== 'list') {
    base += `；内部编号：${values.map((v) => DOW_INTERNAL_NAMES[v]).join('、')}`
  }
  return base
}

/* ---------- 主入口 ---------- */

/**
 * 解析 cron 表达式
 * @param {string} expr 表达式（5 / 6 / 7 段或 @ 别名）
 * @param {{ mode?: 'vixie'|'quartz' }} [opts] 默认 vixie（标准）语义
 * @returns {{ ok:false, empty:true } | { ok:false, error:string } | { ok:true, mode, layout:string[], fields:object[], byKey:object }}
 */
export function parseCron(expr, { mode = 'vixie' } = {}) {
  try {
    const raw = String(expr ?? '').trim()
    if (!raw) return { ok: false, empty: true } // 空输入走空态引导而非「段数不合法」报错（真机反馈）
    let body = raw
    if (body.startsWith('@')) {
      const key = body.toLowerCase()
      if (key === '@reboot') fail('@reboot 不支持：无法计算下次触发时间（本工具仅解析定时表达式）')
      if (!ALIASES[key]) fail(`未知的别名 «${body}»（支持：${Object.keys(ALIASES).join(' / ')}）`)
      body = ALIASES[key]
    }
    const parts = body.split(/\s+/).filter((p) => p.length)
    const layout = LAYOUTS[parts.length]
    if (!layout) {
      fail(`段数不合法：标准 cron 为 5 段（分 时 日 月 周），Quartz 为 6–7 段（秒 分 时 日 月 周 [年]），当前 ${parts.length} 段`)
    }

    /* 标准模式下出现 ? 直接提示切换（? 属 Quartz 语法） */
    if (mode === 'vixie' && parts.some((p) => p.includes('?'))) {
      fail('«?» 为 Quartz 特有写法（当前标准模式）：标准模式请改用 *，或切换 Quartz 模式')
    }

    const fields = layout.map((key, i) => {
      const def = DEFS[key]
      const spec = parts[i]
      const items = spec.split(',')
      if (items.some((it) => !it.length)) fail(`第 ${i + 1} 字段（${def.name}）：存在空项（连续逗号或首尾逗号）`)

      const valueSet = new Set()
      const specials = []
      const itemInfos = []
      let sawWild = false
      for (const item of items) {
        const r = parseItem(item, def, mode, i + 1)
        if (r.kind === 'special') {
          specials.push(...r.specials)
          itemInfos.push({ kind: 'special' })
        } else {
          if (r.kind === 'wild') sawWild = true
          for (const v of r.values) valueSet.add(v)
          itemInfos.push(r)
        }
      }

      const values = [...valueSet].sort((x, y) => x - y)
      const wildcard = sawWild && items.length === 1
      let kind
      if (wildcard) kind = 'wild'
      else if (specials.length) kind = 'special'
      else if (items.length > 1) kind = 'list'
      else kind = itemInfos[0].kind

      const text = buildFieldText(def, kind, itemInfos.length === 1 ? itemInfos[0] : null, values, specials, spec)

      return {
        key: def.key,
        name: def.name,
        spec,
        wildcard,
        kind,
        values,
        specials,
        text,
        pos: i + 1,
      }
    })

    const byKey = Object.fromEntries(fields.map((f) => [f.key, f]))
    return { ok: true, mode, layout, fields, byKey }
  } catch (e) {
    if (e && e.cronFail) return { ok: false, error: e.cronFail }
    throw e
  }
}

/* ============================================================
   下次触发搜索（D7）：年 → 月 → 日 → 时间 四级回跳
   ============================================================ */

const lastDayOf = (y, m) => new Date(y, m, 0).getDate()
const dowOf = (y, m, d) => new Date(y, m - 1, d).getDay()

/** 每月最后一个工作日（周末前移：周六 → 周五，周日 → 周五） */
function lastWeekdayOf(y, m) {
  const ld = lastDayOf(y, m)
  const w = dowOf(y, m, ld)
  if (w === 6) return ld - 1
  if (w === 0) return ld - 2
  return ld
}

/** 最接近 n 日的工作日（月末不跨月：超出则向月内回移） */
function nearestWeekdayOf(y, m, n) {
  const w = dowOf(y, m, n)
  if (w >= 1 && w <= 5) return n
  if (w === 6) return n === 1 ? 3 : n - 1
  const ld = lastDayOf(y, m)
  return n === ld ? n - 2 : n + 1
}

/** 指定周几在月内最后一次出现的日期 */
function lastDowOf(y, m, dow) {
  const ld = lastDayOf(y, m)
  return ld - ((dowOf(y, m, ld) - dow + 7) % 7)
}

/** 指定周几在月内第 nth 次出现的日期（超出月末返回 null） */
function nthDowOf(y, m, dow, nth) {
  const first = 1 + ((dow - dowOf(y, m, 1) + 7) % 7)
  const d = first + (nth - 1) * 7
  return d <= lastDayOf(y, m) ? d : null
}

/** 日字段是否命中（显式集合 ∪ 特殊项） */
function domMatch(dom, y, m, d) {
  if (dom.values.includes(d)) return true
  if (!dom.specials.length) return false
  return dom.specials.some((sp) => {
    if (sp.type === 'L') return d === lastDayOf(y, m)
    if (sp.type === 'lastOffset') return d === lastDayOf(y, m) - sp.n
    if (sp.type === 'LW') return d === lastWeekdayOf(y, m)
    if (sp.type === 'nearest') return d === nearestWeekdayOf(y, m, sp.n)
    return false
  })
}

/** 周字段是否命中（显式集合 ∪ nL / n#m） */
function dowMatch(dow, y, m, d, dowI) {
  if (dow.values.includes(dowI)) return true
  if (!dow.specials.length) return false
  return dow.specials.some((sp) => {
    if (sp.type === 'lastDow') return dowI === sp.dow && d === lastDowOf(y, m, sp.dow)
    if (sp.type === 'nthDow') return dowI === sp.dow && d === nthDowOf(y, m, sp.dow, sp.nth)
    return false
  })
}

/** 日匹配器：承载 D2 语义（标准 = 日/周同时受限取 OR；Quartz = AND） */
function makeDayMatcher(parsed) {
  const dom = parsed.byKey.dom
  const dow = parsed.byKey.dow
  const domRestricted = !dom.wildcard
  const dowRestricted = !dow.wildcard
  const both = domRestricted && dowRestricted
  const isQuartz = parsed.mode === 'quartz'
  return (y, m, d) => {
    if (!both) {
      if (domRestricted) return domMatch(dom, y, m, d)
      if (dowRestricted) return dowMatch(dow, y, m, d, dowOf(y, m, d))
      return true
    }
    const a = domMatch(dom, y, m, d)
    const b = dowMatch(dow, y, m, d, dowOf(y, m, d))
    return isQuartz ? a && b : a || b
  }
}

/**
 * 搜索下一次触发时间
 * @param {object} parsed parseCron 的 ok 结果
 * @param {number} now 当前时间戳（毫秒）；从 now + 1s 起算（恰好命中时不重复计当前时刻）
 * @param {{ count?: number, horizonYears?: number }} [opts] 地平线默认 5 年
 * @returns {{ items: Date[], exhausted: boolean }} exhausted = 地平线内未找满 count 个
 */
export function nextFires(parsed, now, { count = 5, horizonYears = 5 } = {}) {
  if (!parsed || !parsed.ok) return { items: [], exhausted: true }
  const f = parsed.byKey
  const hasSec = parsed.layout.includes('second')

  const sorted = (arr) => [...arr].sort((a, b) => a - b)
  const secList = sorted(hasSec ? f.second.values : [0])
  const minList = sorted(f.minute.values)
  const hourList = sorted(f.hour.values)
  const monList = sorted(f.month.values)
  const yearSet = parsed.layout.includes('year') ? new Set(f.year.values) : null
  const dayOk = makeDayMatcher(parsed)

  let t = new Date(now + 1000)
  t.setMilliseconds(0)
  const horizon = new Date(t)
  horizon.setFullYear(horizon.getFullYear() + horizonYears)

  const items = []
  let guard = 500000 // 死循环保险丝（正常最坏 ~2 万次日跳转）
  while (items.length < count && guard-- > 0) {
    if (t > horizon) break
    const y = t.getFullYear()
    if (yearSet && !yearSet.has(y)) {
      const next = [...yearSet].find((v) => v > y)
      if (next === undefined) break
      t.setFullYear(next, 0, 1)
      t.setHours(0, 0, 0, 0)
      continue
    }
    const mo = t.getMonth() + 1
    if (!monList.includes(mo)) {
      const next = monList.find((v) => v > mo)
      if (next !== undefined) t.setMonth(next - 1, 1)
      else t.setFullYear(y + 1, 0, 1)
      t.setHours(0, 0, 0, 0)
      continue
    }
    const d = t.getDate()
    if (!dayOk(y, mo, d)) {
      t.setDate(d + 1)
      t.setHours(0, 0, 0, 0)
      continue
    }
    /* 日内时间扫描：时 → 分 → 秒 三层有序集合，首个 ≥ 当前时刻的组合 */
    const h = t.getHours()
    const mi = t.getMinutes()
    const s = t.getSeconds()
    let found = null
    for (const hh of hourList) {
      if (hh < h) continue
      for (const mm of minList) {
        if (hh === h && mm < mi) continue
        for (const ss of secList) {
          if (hh === h && mm === mi && ss < s) continue
          found = new Date(y, mo - 1, d, hh, mm, ss)
          break
        }
        if (found) break
      }
      if (found) break
    }
    if (!found) {
      t.setDate(d + 1)
      t.setHours(0, 0, 0, 0)
      continue
    }
    items.push(found)
    t = new Date(found.getTime() + 1000)
  }
  return { items, exhausted: items.length < count }
}

/* ============================================================
   中文描述（D9）
   ============================================================ */

const pad2 = (n) => String(n).padStart(2, '0')
const isContiguous = (values) => values.length > 1 && values.every((v, i) => i === 0 || v === values[i - 1] + 1)
const stepOf = (field) => (field.values.length > 1 ? field.values[1] - field.values[0] : 1)

function domPartOf(dom) {
  if (dom.wildcard) return ''
  if (dom.kind === 'step') return `每 ${stepOf(dom)} 天`
  const texts = []
  for (const sp of dom.specials) {
    if (sp.type === 'L') texts.push('每月最后一天')
    else if (sp.type === 'lastOffset') texts.push(`每月最后一天前 ${sp.n} 天`)
    else if (sp.type === 'LW') texts.push('每月最后一个工作日')
    else if (sp.type === 'nearest') texts.push(`每月最接近 ${sp.n} 日的工作日`)
  }
  if (dom.values.length) {
    if (isContiguous(dom.values)) texts.push(`每月 ${dom.values[0]} 至 ${dom.values[dom.values.length - 1]} 日`)
    else texts.push(`每月 ${dom.values.map((v) => `${v} 日`).join('、')}`)
  }
  return texts.join('、')
}

function dowPartOf(dow) {
  if (dow.wildcard) return ''
  const texts = []
  for (const sp of dow.specials) {
    if (sp.type === 'lastDow') texts.push(`每月最后一个${DOW_INTERNAL_NAMES[sp.dow]}`)
    else if (sp.type === 'nthDow') texts.push(`每月第 ${sp.nth} 个${DOW_INTERNAL_NAMES[sp.dow]}`)
  }
  if (dow.values.length) {
    if (dow.values.join(',') === '1,2,3,4,5') texts.push('工作日')
    else if (dow.values.join(',') === '0,6') texts.push('周末')
    else if (isContiguous(dow.values)) texts.push(`${DOW_INTERNAL_NAMES[dow.values[0]]}至${DOW_INTERNAL_NAMES[dow.values[dow.values.length - 1]]}`)
    else if (dow.values.length === 1) texts.push(`每${DOW_INTERNAL_NAMES[dow.values[0]]}`)
    else texts.push(dow.values.map((v) => `每${DOW_INTERNAL_NAMES[v]}`).join('、'))
  }
  return texts.join('、')
}

function timePartOf(f) {
  const hasSec = !!f.second
  const sec = hasSec ? f.second : null
  const secWild = !hasSec || sec.wildcard
  const min = f.minute
  const hour = f.hour
  const secIsZero = hasSec && !secWild && sec.values.length === 1 && sec.values[0] === 0
  const secSingle0 = secWild || secIsZero
  const hm = (h, m, secVal) => {
    const base = `${pad2(h)}:${pad2(m)}`
    return secVal !== undefined && secVal !== 0 ? `${base}:${pad2(secVal)}` : base
  }

  if (hasSec && !secWild && sec.kind === 'step' && min.values.length === 1 && min.values[0] === 0 && hour.values.length === 1 && hour.values[0] === 0) {
    return `每 ${stepOf(sec)} 秒`
  }
  if (min.wildcard && hour.wildcard) {
    /* 秒通配 = 每秒；秒单值 = 每小时第 N 秒（0 即每小时整点）；多值枚举（审查 I-1：不得误标「每秒」） */
    if (secWild) return '每秒'
    if (sec.values.length === 1) return sec.values[0] === 0 ? '每小时' : `每小时第 ${sec.values[0]} 秒`
    return `每小时第 ${sec.values.join('、')} 秒`
  }
  if (hour.wildcard && min.values.length === 1 && secSingle0) {
    return min.values[0] === 0 ? '每小时' : `每小时第 ${min.values[0]} 分`
  }
  if (min.kind === 'step' && hour.wildcard && secSingle0) {
    return min.values[0] === 0 ? `每 ${stepOf(min)} 分钟` : `每 ${stepOf(min)} 分钟（自第 ${min.values[0]} 分起）`
  }
  if (hour.kind === 'step' && min.values.length === 1 && min.values[0] === 0 && secSingle0) {
    return hour.values[0] === 0 ? `每 ${stepOf(hour)} 小时` : `每 ${stepOf(hour)} 小时（自 ${hour.values[0]} 时起）`
  }
  if (hour.values.length === 1 && min.values.length === 1) {
    if (!hasSec) return `${pad2(hour.values[0])}:${pad2(min.values[0])}`
    if (secWild) return hm(hour.values[0], min.values[0], 0)
    if (!secWild && sec.values.length === 1) return hm(hour.values[0], min.values[0], sec.values[0])
    return `${pad2(hour.values[0])}:${pad2(min.values[0])}:${sampleList(sec.values)}`
  }
  /* 多值时 / 分兜底枚举（审查 M-1：不写「X 分起」误导方向性） */
  const hourText = hour.wildcard ? '每小时' : hour.values.map(pad2).join('、')
  const minText = min.wildcard ? '每分' : min.values.map(pad2).join('、')
  return `${hourText} 点 ${minText} 分`
}

/**
 * 生成中文描述（模板：[年] [月]的[日/周] [时间]；周 1–5 特判「工作日」、{0,6} 特判「周末」）
 * 解析失败返回空串（UI 由 error 分支负责展示）。
 */
export function describeCron(parsed) {
  if (!parsed || !parsed.ok) return ''
  const f = parsed.byKey
  const domP = domPartOf(f.dom)
  const dowP = dowPartOf(f.dow)
  const both = !f.dom.wildcard && !f.dow.wildcard
  let dayPart
  if (domP && dowP) dayPart = `${domP}${parsed.mode === 'quartz' ? '且' : '或'}${dowP}`
  else dayPart = domP || dowP || '每天'

  let monthPart = ''
  const mon = f.month
  if (!mon.wildcard) {
    /* 单月 + 单日（无周限制）合并为「每年 M 月 D 日」 */
    if (mon.values.length === 1 && f.dom.values.length === 1 && !f.dom.specials.length && !dowP) {
      dayPart = `每年 ${mon.values[0]} 月 ${f.dom.values[0]} 日`
    } else if (mon.kind === 'step') {
      monthPart = `每 ${stepOf(mon)} 个月`
    } else {
      monthPart = `${mon.values.map((v) => `${v} 月`).join('、')}的`
    }
  }

  const yearPart = parsed.layout.includes('year') && !f.year.wildcard
    ? `${f.year.values.join('、')} 年`
    : ''

  const timePart = timePartOf(f)
  /* 纯频率时间词（每秒 / 每小时 / 每 N 分钟…）与「每天」语义重复，去重 */
  if (dayPart === '每天' && timePart.startsWith('每')) dayPart = ''
  return [yearPart, `${monthPart}${dayPart}`, timePart].filter(Boolean).join(' ').trim()
}
