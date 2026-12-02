/**
 * UUID 生成（PRD 4.5.1 / 技术设计 §11.7）
 * · crypto.getRandomValues 实现标准 RFC 4122 v4（版本位 / 变体位）
 * · 批量 1–100；格式：标准（连字符小写）/ 无连字符 / 大写
 * · 唯一性由 128bit 随机源保证，不做去重检查
 */

export const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** 默认随机源 */
function defaultRandom(len) {
  if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
    throw new Error('当前环境缺少 crypto.getRandomValues')
  }
  return crypto.getRandomValues(new Uint8Array(len))
}

/**
 * 生成单个 UUID v4
 * @param {(len:number) => Uint8Array} random 可注入随机源（测试用）
 */
export function uuidV4(random = defaultRandom) {
  const b = random(16)
  b[6] = (b[6] & 0x0f) | 0x40 // 版本位 → 4
  b[8] = (b[8] & 0x3f) | 0x80 // 变体位 → 10x
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * 格式变换
 * @param {'standard'|'none'|'upper'} format
 */
export function formatUuid(u, format = 'standard') {
  const t = String(u ?? '').trim().toLowerCase()
  if (format === 'none') return t.replace(/-/g, '')
  if (format === 'upper') return t.toUpperCase()
  return t
}

/**
 * 批量生成
 * @param {number} count 1–100（越界自动收敛）
 */
export function generateUuids(count, format = 'standard', random) {
  const n = Math.min(100, Math.max(1, Math.floor(Number(count) || 1)))
  return Array.from({ length: n }, () => formatUuid(uuidV4(random), format))
}

/* ============================================================
   UUID v7（RFC 9562，R2.1）与 ULID（D1–D4）
   ============================================================ */

/** 48bit 毫秒时间戳上限（v7 / ULID 共用） */
const TS48_MAX = 281474976710655

export const UUID_V7_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/

/** ULID 字母表：Crockford Base32（排除 I / L / O / U），规范输出恒为大写 */
const ULID_ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

const clampTs = (ms) => {
  const n = Math.floor(Number(ms) || 0)
  return Math.min(Math.max(n, 0), TS48_MAX)
}

const hexForm = (bytes) => {
  const hex = Array.from(bytes, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * 生成 UUID v7：48bit 毫秒时间戳（大端）+ ver 7 + rand_a 12bit + variant 10x + rand_b 62bit
 * @param {number|Date} [nowMs] 毫秒时间戳（可注入，测试固定）
 * @param {(len:number) => Uint8Array} [random] 可注入随机源
 */
export function uuidV7(nowMs = Date.now(), random = defaultRandom) {
  const b = random(16)
  const ts = clampTs(nowMs)
  let rest = ts
  for (let i = 5; i >= 0; i--) {
    b[i] = rest % 256
    rest = Math.floor(rest / 256)
  }
  b[6] = (b[6] & 0x0f) | 0x70 // 版本位 → 7
  b[8] = (b[8] & 0x3f) | 0x80 // 变体位 → 10x
  return hexForm(b)
}

/** ULID 编码：时间 48bit → 10 字符（大端，首字符 3bit 有效）+ 随机 80bit → 16 字符 × 5bit */
function encodeUlid(time, rand) {
  const out = Array(26)
  let t = time
  for (let i = 9; i >= 0; i--) {
    out[i] = ULID_ALPHA[t % 32]
    t = Math.floor(t / 32)
  }
  let r = rand & ((1n << 80n) - 1n)
  for (let i = 25; i >= 10; i--) {
    out[i] = ULID_ALPHA[Number(r & 31n)]
    r >>= 5n
  }
  return out.join('')
}

/**
 * 生成 ULID：48bit 毫秒时间戳 + 80bit 随机数（Crockford Base32，26 字符大写）
 * @param {number|Date} [nowMs]
 * @param {(len:number) => Uint8Array} [random] 每次抽取 10 字节
 */
export function ulid(nowMs = Date.now(), random = defaultRandom) {
  const bytes = random(10)
  let rand = 0n
  for (const b of bytes) rand = (rand << 8n) | BigInt(b & 0xff)
  return encodeUlid(clampTs(nowMs), rand)
}

/**
 * ULID Monotonic 工厂（D4）：同毫秒不重抽随机数、80bit 随机位 +1（批内严格递增）；
 * 随机位溢出（≈不可能）时间 +1、随机位归零重新递增；新毫秒重抽全新随机数。
 * @param {(len:number) => Uint8Array} [random]
 * @param {() => number} [now] 毫秒时间源（可注入）
 * @returns {() => string} 每次调用产出一个 ULID
 */
export function monotonicUlid(random = defaultRandom, now = Date.now) {
  let lastTime = -1
  let lastRand = 0n
  return () => {
    let t = clampTs(now())
    if (t > lastTime) {
      lastTime = t
      const bytes = random(10)
      let r = 0n
      for (const b of bytes) r = (r << 8n) | BigInt(b & 0xff)
      lastRand = r
    } else {
      t = lastTime
      lastRand += 1n
      if (lastRand > (1n << 80n) - 1n) {
        lastRand = 0n
        lastTime = Math.min(lastTime + 1, TS48_MAX)
      }
    }
    return encodeUlid(lastTime, lastRand)
  }
}

/**
 * 统一批量入口（D6）：版本 v4 | v7 | ulid；数量收敛 1–100；格式仅作用于 UUID（ULID 恒大写，D5）
 * @param {number} count
 * @param {'v4'|'v7'|'ulid'} [version]
 * @param {'standard'|'none'|'upper'} [format]
 * @param {{ random?: (len:number) => Uint8Array, now?: (() => number)|number, monotonic?: boolean }} [opts]
 *        monotonic 仅作用于 ULID：批内同毫秒严格递增（默认关，逐个独立随机）
 */
export function generateBatch(count, version = 'v4', format = 'standard', { random, now, monotonic = false } = {}) {
  const n = Math.min(100, Math.max(1, Math.floor(Number(count) || 1)))
  const rnd = random ?? defaultRandom
  const nowFn = typeof now === 'function' ? now : () => Number(now ?? Date.now())
  if (version === 'ulid') {
    if (monotonic) {
      const next = monotonicUlid(rnd, nowFn)
      return Array.from({ length: n }, () => next())
    }
    return Array.from({ length: n }, () => ulid(nowFn(), rnd))
  }
  return Array.from({ length: n }, () => {
    const u = version === 'v7' ? uuidV7(nowFn(), rnd) : uuidV4(rnd)
    return formatUuid(u, format)
  })
}
