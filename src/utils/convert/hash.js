/**
 * 哈希增强纯函数（R1.3，v1.2.0）
 * · MD5-16：取标准 32 位摘要 0 基 slice(8, 24)（第 9–24 字符），与常见「16 位 MD5」
 *   工具口径一致（123456 → 49ba59abbe56e057、admin → 7a57a5a743894a0e）；
 * · Salt：前缀 / 后缀两种拼接模式（摘要 = md5/sha(salt ∥ 原文) 或 (原文 ∥ salt)），
 *   salt 为空即完全关闭，不参与拼接；
 * · 随机字符串：crypto.getRandomValues + 拒绝采样（剔除 ≥ 248 的字节，避免 % 62 模偏差），
 *   字符集 A–Z a–z 0–9；random 参数可注入（测试用，参照 uuid.js 的注入模式）。
 */

const MD5_32_RE = /^[0-9a-f]{32}$/

/**
 * 32 位 MD5 → 16 位（0 基 slice(8, 24)）。
 * 入参非法（非 32 位十六进制，含「不可用」等占位文案）返回空串，UI 据此隐藏该行。
 */
export function md5Short(md5Hex) {
  const t = String(md5Hex ?? '')
    .trim()
    .toLowerCase()
  return MD5_32_RE.test(t) ? t.slice(8, 24) : ''
}

/**
 * Salt 拼接：mode = 'prefix'（salt + text）| 'suffix'（text + salt）。
 * salt 为空（空串 / null / undefined）时原文返回；salt 本身原样拼接，不做 trim。
 */
export function composeSalt(text, salt, mode = 'prefix') {
  const t = String(text ?? '')
  const s = String(salt ?? '')
  if (!s) return t
  return mode === 'suffix' ? t + s : s + t
}

/** 拼接规则文案（UI 明示拼接规则，迭代计划 R1.3） */
export function saltRuleText(salt, mode) {
  if (!String(salt ?? '')) return '未启用 Salt：直接计算原文摘要'
  return mode === 'suffix' ? 'md5/sha(文本 + Salt)' : 'md5/sha(Salt + 文本)'
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** 默认随机源 */
function defaultRandom(len) {
  if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
    throw new Error('当前环境缺少 crypto.getRandomValues')
  }
  return crypto.getRandomValues(new Uint8Array(len))
}

/**
 * 生成随机字符串：len 位（1–64，越界收敛，默认 16），字符集 A–Z a–z 0–9。
 * 拒绝采样：只接受 < 248 的字节（256 - 256 % 62），余下按 % 62 映射，
 * 保证 62 个字符出现概率严格相等；random 可注入（测试用）。
 */
export function randomString(len = 16, random = defaultRandom) {
  const num = Number(len)
  const n = Math.min(64, Math.max(1, Math.floor(Number.isFinite(num) ? num : 16)))
  const max = 256 - (256 % ALPHABET.length) // 248
  let out = ''
  let guard = n * 8 + 64 // 保险丝：注入源持续返回无效字节（如空数组）时终止而非死循环（审查 M-2）
  while (out.length < n && guard-- > 0) {
    const bytes = random((n - out.length) * 2)
    for (const b of bytes) {
      if (b >= max) continue
      out += ALPHABET[b % ALPHABET.length]
      if (out.length === n) break
    }
  }
  if (out.length < n) throw new Error('随机源异常：持续返回无效字节，无法生成随机字符串')
  return out
}
