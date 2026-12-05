/**
 * 假数据生成 · 随机原语（R3.1，v1.3.0）
 * · 默认源 crypto.getRandomValues（渲染进程可用），random 注入约定同 uuid.js：(len) => Uint8Array
 * · int 用 32bit 拒绝采样保证均匀；保险丝 64 次重试后抛错（hash.js randomString M-2 同款先例）
 */

export function defaultRandom(len) {
  if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
    throw new Error('当前环境缺少 crypto.getRandomValues')
  }
  return crypto.getRandomValues(new Uint8Array(len))
}

/**
 * 创建 rng 实例：{ int, pick, weighted, chance, random }
 * @param {(len:number) => Uint8Array} [random] 可注入随机字节源
 */
export function createRng(random = defaultRandom) {
  const int = (min, max) => {
    const lo = Math.floor(min)
    const hi = Math.floor(max)
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) {
      throw new Error(`随机区间非法：[${min}, ${max}]`)
    }
    if (lo === hi) return lo
    const range = hi - lo + 1
    const limit = Math.floor(0x100000000 / range) * range
    if (limit === 0) throw new Error('随机区间过大：超出 32bit 随机能力')
    for (let guard = 0; guard < 64; guard++) {
      const b = random(4)
      const v = (((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0)
      if (v < limit) return lo + (v % range)
    }
    throw new Error('随机源异常：持续返回无效字节')
  }

  const pick = (arr) => {
    if (!Array.isArray(arr) || arr.length === 0) throw new Error('pick 来源为空或非数组')
    return arr[int(0, arr.length - 1)]
  }

  /**
   * 加权抽取。entries 元素为数组，默认取下标 1 为权重（如 [值, 权重]）；
   * 权重必须为非负整数（小数权重会造成静默分布偏差，直接拒绝）
   */
  const weighted = (entries, weightOf = (e) => e[1]) => {
    const ws = entries.map((e) => Number(weightOf(e)))
    for (const w of ws) {
      if (!Number.isInteger(w) || w < 0) {
        throw new Error(`加权抽取权重必须为非负整数`)
      }
    }
    const total = ws.reduce((s, w) => s + w, 0)
    if (total <= 0) throw new Error('加权抽取总权重必须大于 0')
    let r = int(0, total - 1)
    for (let i = 0; i < entries.length; i++) {
      r -= ws[i]
      if (r < 0) return entries[i]
    }
    return entries[entries.length - 1]
  }

  const chance = (p) => int(1, 10000) <= Math.round(p * 10000)

  return { int, pick, weighted, chance, random }
}

/** 默认 rng（W12 UI 直用；测试一律注入种子源） */
export function createDefaultRng() {
  return createRng(defaultRandom)
}

/**
 * 批量生成 + 批内去重（spec §7）：逐项重抽上限 10 次，仍重复则保留（极小概率）。
 * @param {number} count 1–100（越界收敛）
 * @param {(rng) => string} gen 单项生成器
 * @param {object} rng createRng 实例
 * @param {boolean} [enabled=true] 关闭时不去重
 */
export function generateUnique(count, gen, rng, enabled = true) {
  const n = Math.min(100, Math.max(1, Math.floor(Number(count) || 1)))
  const out = []
  const seen = new Set()
  for (let i = 0; i < n; i++) {
    let item = gen(rng)
    if (enabled) {
      for (let t = 0; t < 10 && seen.has(item); t++) item = gen(rng)
    }
    seen.add(item)
    out.push(item)
  }
  return out
}
