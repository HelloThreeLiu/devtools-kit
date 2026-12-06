/**
 * 文件哈希纯函数（R2.4，W13）
 * · CRC32（IEEE 802.3 反射表驱动，poly 0xEDB88320）：init/update/finish 三段式支持流式增量，
 *   与 preload CJS 侧实现同算法（标准向量 '123456789' → cbf43926 双侧钉死）
 * · FORMAT_ALGOS：UI 勾选与结果展示的算法清单（md5/sha1/sha256/sha512 + crc32）
 * · bytesFmt：文件大小展示（1024 进制）
 */

export const FORMAT_ALGOS = ['md5', 'sha1', 'sha256', 'sha512', 'crc32']

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

/** CRC32 寄存器初值 */
export function crc32Init() {
  return 0xffffffff
}

/** 增量更新寄存器（流式逐块调用，与一次性结果等价） */
export function crc32Update(reg, u8) {
  let c = reg >>> 0
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8)
  return c >>> 0
}

/** 寄存器 → 8 位小写 hex */
export function crc32Finish(reg) {
  return ((reg ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0')
}

/** 文件大小展示：B / KB / MB / GB（1024 进制，一位小数去尾零） */
export function bytesFmt(n) {
  const num = Number(n)
  if (!Number.isFinite(num) || num <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let v = num
  let u = 0
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024
    u++
  }
  if (u === 0) return `${num} B`
  const s = v.toFixed(1).replace(/\.0$/, '')
  return `${s} ${units[u]}`
}

/**
 * 多文件对比分组（R2.4 W14）：done 文件按基准算法摘要分组。
 * 无该算法结果的文件不进组（UI 置「未算」区）；dup 组按组内文件数降序，
 * unique 组按组内首个文件名 zh locale 排序。
 * @param {{ name: string, algos: Record<string,string> }[]} files
 * @param {string} algo 基准算法 id
 * @returns {{ dup: { hash: string, files: object[] }[], unique: { hash: string, files: object[] }[] }}
 */
export function groupByAlgoHash(files, algo) {
  const map = new Map()
  for (const f of files ?? []) {
    const hash = f?.algos?.[algo]
    if (!hash) continue
    if (!map.has(hash)) map.set(hash, [])
    map.get(hash).push(f)
  }
  const dup = []
  const unique = []
  for (const [hash, fs] of map) {
    if (fs.length > 1) dup.push({ hash, files: fs })
    else unique.push({ hash, files: fs })
  }
  dup.sort((a, b) => b.files.length - a.files.length)
  unique.sort((a, b) => (a.files[0]?.name ?? '').localeCompare(b.files[0]?.name ?? '', 'zh-Hans-CN'))
  return { dup, unique }
}
