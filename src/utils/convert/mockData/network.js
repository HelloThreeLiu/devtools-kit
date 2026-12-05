/**
 * 假数据生成 · IP 地址（R3.1）
 * IPv4：默认「公网」排除全部私有/特殊段（含 CGNAT、链路本地、TEST-NET、组播、保留段）；
 * includePrivate 开关放行私网（10/8、172.16/12、192.168/16），特殊段恒排除。
 * IPv6：随机 128 位，full 为 8 组 4 位十六进制，compact 按 RFC 5952 压缩
 * （去前导零、小写、最长零段 ≥2 替换为 ::、并列取最左）。
 */

/**
 * IPv4 分类：'reserved'（恒排除）/ 'private'（includePrivate 可放行）/ 'public'。
 * @param {number[]} o 4 个 0–255 八位组
 */
export function v4SpecialClass(o) {
  const [a, b, c] = o
  if (a === 0 || a === 127 || a >= 224) return 'reserved'
  if (a === 100 && b >= 64 && b <= 127) return 'reserved' // CGNAT 100.64/10
  if (a === 169 && b === 254) return 'reserved' // 链路本地
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return 'reserved' // 192.0.0/24、TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return 'reserved' // 6to4 中继
  if (a === 198 && (b === 18 || b === 19)) return 'reserved' // 基准测试 198.18/15
  if (a === 198 && b === 51 && c === 100) return 'reserved' // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return 'reserved' // TEST-NET-3
  if (a === 10) return 'private'
  if (a === 172 && b >= 16 && b <= 31) return 'private'
  if (a === 192 && b === 168) return 'private'
  return 'public'
}

/**
 * 生成 IPv4。
 * @param {{ includePrivate?: boolean }} [opts]
 */
export function genIpv4(rng, { includePrivate = false } = {}) {
  for (let guard = 0; guard < 512; guard++) {
    const a = rng.int(1, 223) // 首八位避开 0/8 与组播/保留（≥224）
    const b = rng.int(0, 255)
    const c = rng.int(0, 255)
    const d = rng.int(0, 255)
    const cls = v4SpecialClass([a, b, c, d])
    if (cls === 'public' || (includePrivate && cls === 'private')) {
      return `${a}.${b}.${c}.${d}`
    }
  }
  throw new Error('随机源异常：IPv4 生成重试超限')
}

/** RFC 5952 压缩：full 为 8 组 4 位十六进制冒号分隔（大小写均可，输出恒小写） */
export function compressV6(full) {
  const groups = full.split(':').map((g) => g.replace(/^0+(?=.)/, '').toLowerCase())
  let bestStart = -1
  let bestLen = 0
  let curStart = -1
  let curLen = 0
  groups.forEach((g, i) => {
    if (g === '0') {
      if (curStart < 0) {
        curStart = i
        curLen = 1
      } else {
        curLen++
      }
      if (curLen > bestLen) {
        bestStart = curStart
        bestLen = curLen
      }
    } else {
      curStart = -1
      curLen = 0
    }
  })
  if (bestLen >= 2) {
    const head = groups.slice(0, bestStart).join(':')
    const tail = groups.slice(bestStart + bestLen).join(':')
    return `${head}::${tail}`
  }
  return groups.join(':')
}

/** 生成 IPv6：{ full: 'xxxx:…:xxxx', compact: RFC 5952 } */
export function genIpv6(rng) {
  const bytes = rng.random(16)
  const groups = []
  for (let i = 0; i < 16; i += 2) {
    groups.push(((bytes[i] << 8) | bytes[i + 1]).toString(16).padStart(4, '0'))
  }
  const full = groups.join(':')
  return { full, compact: compressV6(full) }
}
