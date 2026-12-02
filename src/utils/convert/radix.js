/**
 * 进制转换（PRD 4.3.5 / 技术设计 §11.6）
 * · BigInt 计算，规避 >2^53−1 精度丢失
 * · 自动识别 0b / 0o / 0x 前缀（优先于所选进制）
 * · 超出安全整数范围时提示精度说明
 */

const DIGIT_RE = { 2: /^[01]+$/, 8: /^[0-7]+$/, 10: /^[0-9]+$/, 16: /^[0-9a-f]+$/ }
const PREFIX = { 2: '0b', 8: '0o', 10: '', 16: '0x' }
const PREFIX_BASE = { '0b': 2, '0o': 8, '0x': 16 }
const BASE_NAME = { 2: '二进制', 8: '八进制', 10: '十进制', 16: '十六进制' }
const SAFE = BigInt(Number.MAX_SAFE_INTEGER) // 2^53 − 1

/**
 * @param {string} input 支持前缀 0b/0o/0x 与负号
 * @param {2|8|10|16} base 所选进制（有前缀时被前缀覆盖）
 * @returns {{ ok:true, n:BigInt, base:number, detected:boolean, warning?:string,
 *             outputs:{ bin:string, oct:string, dec:string, hex:string, b36:string } }
 *            | { ok:false, error:string }
 *            | { ok:false, empty:true }}
 */
export function convertRadix(input, base = 10) {
  let s = String(input ?? '').trim().toLowerCase()
  if (!s) return { ok: false, empty: true }

  let sign = ''
  let digits = s
  let detected = null

  const pm = s.match(/^(-?)(0[bxo])([0-9a-f]+)$/)
  if (pm) {
    sign = pm[1]
    digits = pm[3]
    detected = PREFIX_BASE[pm[2]]
  } else {
    const m = s.match(/^(-?)([0-9a-z]+)$/)
    if (!m) return { ok: false, error: `无法识别「${s}」：请输入数字（支持负号与 0b / 0o / 0x 前缀）` }
    sign = m[1]
    digits = m[2]
  }

  const eff = detected || base
  if (!DIGIT_RE[eff].test(digits)) {
    const expect = { 2: '0 / 1', 8: '0–7', 10: '0–9', 16: '0–9 与 a–f' }[eff]
    return { ok: false, error: `「${digits}」不是有效的 ${BASE_NAME[eff]}：${eff} 进制只接受 ${expect}` }
  }

  const n = BigInt(sign + PREFIX[eff] + digits)

  let warning
  if (detected) warning = `识别到前缀，按 ${BASE_NAME[eff]} 处理`
  if (n > SAFE || n < -SAFE) warning = '超出 JavaScript 安全整数范围（±2⁵³−1），已用 BigInt 精确处理'

  return {
    ok: true,
    n,
    base: eff,
    detected: !!detected,
    warning,
    outputs: {
      bin: n.toString(2),
      oct: n.toString(8),
      dec: n.toString(10),
      hex: n.toString(16),
      b36: n.toString(36),
    },
  }
}

/* ============================================================
   小数进制（R2.2，D1–D5）：BigInt 精确有理数 + 乘基取整
   ============================================================ */

/** 小数位精度上限：IEEE 754 双精度尾数口径（D2） */
export const MAX_FRAC_DIGITS = 52

const DIGIT_CHARS = '0123456789abcdef'

/** 解析（含小数点 / 负号 / 前缀），返回 num/den 精确有理数的构成要素 */
function parseFractional(input, base = 10) {
  let s = String(input ?? '').trim().toLowerCase()
  if (!s) return { ok: false, empty: true }

  let neg = false
  if (s.startsWith('-')) {
    neg = true
    s = s.slice(1)
  } else if (s.startsWith('+')) {
    s = s.slice(1)
  }

  let eff = base
  let detected = null
  const pm = s.match(/^(0[bxo])([0-9a-f.]+)$/)
  if (pm) {
    detected = PREFIX_BASE[pm[1]]
    eff = detected
    s = pm[2]
  }

  const parts = s.split('.')
  if (parts.length > 2) return { ok: false, error: '包含多个小数点：小数点最多出现一次' }
  const intPart = parts[0] ?? ''
  const fracPart = parts[1] ?? ''
  if (!intPart && !fracPart) return { ok: false, error: '没有可解析的数字' }

  const expect = { 2: '0 / 1', 8: '0–7', 10: '0–9', 16: '0–9 与 a–f' }[eff]
  const checkPart = (label, part) => {
    if (!part) return null
    const re = DIGIT_RE[eff]
    const idx = [...part].findIndex((c) => !re.test(c))
    if (idx === -1) return null
    return `${label}第 ${idx + 1} 个字符 «${part[idx]}» 不是有效的${BASE_NAME[eff]}数字（${eff} 进制只接受 ${expect}）`
  }
  const err = checkPart('整数部分', intPart) || checkPart('小数部分', fracPart)
  if (err) return { ok: false, error: err }

  return { ok: true, neg, intPart, fracPart, effBase: eff, detected: !!detected }
}

/** 有理数 → B 进制串（整数部分 BigInt toString + 小数部分乘基取整，52 位封顶） */
function toBaseText(neg, num, den, B) {
  const intVal = num / den
  const sign = neg ? '-' : ''
  const intStr = intVal.toString(B)
  let r = num % den
  if (r === 0n) return { text: `${sign}${intStr}`, exact: true, truncatedAt: null }
  const digits = []
  let exact = true
  let truncatedAt = null
  const bigB = BigInt(B)
  for (let i = 0; i < MAX_FRAC_DIGITS && r !== 0n; i++) {
    r *= bigB
    digits.push(DIGIT_CHARS[Number(r / den)])
    r %= den
  }
  if (r !== 0n) {
    exact = false
    truncatedAt = MAX_FRAC_DIGITS
  }
  return { text: `${sign}${intStr}.${digits.join('')}`, exact, truncatedAt }
}

/**
 * 进制转换（含小数，R2.2）：2/8/10/16 互转，精确有理数运算
 * · 输入支持负号、小数点（.5 / 19. 容错）、0b/0o/0x 前缀（自动识别，覆盖所选进制）
 * · 小数位保留前导零语义；输出小数部分在余数归零时自然截断（无尾随零）
 * · 目标进制 52 位内余数不归零 → 循环小数，truncatedAt 标注截断位置
 * @param {string} input
 * @param {2|8|10|16} [base]
 * @returns {{ ok:false, empty:true } | { ok:false, error:string } | {
 *   ok:true, base:number, detected:boolean, isInteger:boolean, exact:boolean,
 *   warning?:string, notes:Array<{ key:string, name:string, truncatedAt:number }>,
 *   outputs:{ bin:Object, oct:Object, dec:Object, hex:Object, b36:string }
 * }}
 */
export function convertRadixFractional(input, base = 10) {
  const p = parseFractional(input, base)
  if (!p.ok) return p
  const eff = p.effBase
  const k = p.fracPart.length
  const den = BigInt(eff) ** BigInt(k)
  /* 整数 / 小数数字串均按各自进制交给 BigInt 解析（0b / 0o / 0x / 裸十进制） */
  const intNum = BigInt(PREFIX[eff] + (p.intPart || '0'))
  const fracNum = k ? BigInt(PREFIX[eff] + p.fracPart) : 0n
  const num = intNum * den + fracNum

  const outputs = {
    bin: toBaseText(p.neg, num, den, 2),
    oct: toBaseText(p.neg, num, den, 8),
    dec: toBaseText(p.neg, num, den, 10),
    hex: toBaseText(p.neg, num, den, 16),
  }
  const isInteger = num % den === 0n
  outputs.b36 = isInteger ? (p.neg ? '-' : '') + (num / den).toString(36) : ''

  const names = { bin: '二进制', oct: '八进制', dec: '十进制', hex: '十六进制' }
  const notes = Object.entries(outputs)
    .filter(([key, o]) => o.truncatedAt)
    .map(([key, o]) => ({ key, name: names[key], truncatedAt: o.truncatedAt }))

  return {
    ok: true,
    base: eff,
    detected: p.detected,
    isInteger,
    exact: notes.length === 0,
    warning: p.detected ? `识别到前缀，按 ${BASE_NAME[eff]} 处理` : undefined,
    notes,
    outputs,
  }
}

/* ============================================================
   Hex ↔ UTF-8 文本（R2.2，D6–D7）
   ============================================================ */

/** 剥离空白 / 逗号 / 0x 前缀（大小写均可） */
const HEX_NOISE_RE = /[\s,]|0x/gi

/**
 * 文本 → Hex（UTF-8 字节，输出恒为大写）
 * @param {string} input
 * @param {{ format?: 'contiguous'|'spaced'|'prefixed' }} [opts]
 */
export function textToHex(input, { format = 'contiguous' } = {}) {
  const s = String(input ?? '')
  if (!s) return { ok: false, empty: true }
  const bytes = new TextEncoder().encode(s)
  const parts = Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase())
  const hex =
    format === 'spaced'
      ? parts.join(' ')
      : format === 'prefixed'
        ? parts.map((p) => `0x${p}`).join(' ')
        : parts.join('')
  return { ok: true, hex, byteLen: bytes.length, format }
}

/**
 * Hex → 文本（UTF-8 fatal 解码；容忍空格 / 逗号 / 0x 前缀）
 * 非法字符报位置、奇数长度报原因、非 UTF-8 序列友好报错。
 */
export function hexToText(input) {
  const raw = String(input ?? '')
  if (!raw.trim()) return { ok: false, empty: true }
  const cleaned = raw.replace(HEX_NOISE_RE, '')
  if (!cleaned) return { ok: false, empty: true }

  const bad = Array.from(cleaned).findIndex((c) => !/[0-9a-f]/i.test(c))
  if (bad !== -1) {
    return {
      ok: false,
      error: `第 ${bad + 1} 个字符 «${cleaned[bad]}» 不是十六进制数字（仅支持 0–9 / a–f / A–F；空格、逗号与 0x 前缀会自动忽略）`,
    }
  }
  if (cleaned.length % 2 !== 0) {
    return {
      ok: false,
      error: `十六进制长度为奇数（${cleaned.length} 个字符）：每字节需要 2 个字符，请检查是否少抄了一位`,
    }
  }

  const bytes = new Uint8Array(cleaned.length / 2)
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16)
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return { ok: true, text, byteLen: bytes.length }
  } catch {
    return { ok: false, error: '字节序列不是有效的 UTF-8 文本（请确认编码是否为 UTF-8，或改用字符编码转换工具按字节查看）' }
  }
}
