# W13 实现计划：R2.3 ASCII 码表 + R2.4 文件哈希核心

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付 ASCII 码表工具（双向对照 + 0–127 全表）与文件哈希工具核心（多选 + 五算法流式 + 进度 + 取消/重算），注册双工具（第 23/24 个）并扩容历史白名单，文档同步。

**Architecture:** 纯函数层（`convert/ascii.js`、`convert/fileHash.js`）vitest 全覆盖；preload 桥接受 **contextIsolation 约束——回调函数不可跨桥**，故迭代计划的 `onProgress` 签名落地为「启动 / 轮询 / 取消」三段式：`hashFile` 同步返回 jobId 后台流式计算、`hashProgress(jobId)` 轮询进度与结果、`cancelHash(jobId)` 销毁流（口径偏差已落档，随 Task 7 进 PRD）。UI 双页按 uuid 页模式。

**Tech Stack:** Vue 3、node:crypto / fs（preload CJS）、vitest、utools-api-types。

**执行约定：** main 分支直提；pwsh；工作树目录 `F:\VibeCodingProject\devtools-kit`；基线 561 passed | 1 skipped（HEAD `1a5f70e`）。

---

## 文件结构

| 动作 | 文件 | 职责 |
| --- | --- | --- |
| Create | `src/utils/convert/fileHash.js` | CRC32 表驱动（全量 + 增量）、大小格式化、算法常量 |
| Create | `src/utils/convert/ascii.js` | CTRL_NAMES / ASCII_TABLE / textToAsciiRows / parseCodePoints |
| Modify | `public/preload.js` | services 追加 `hashFile` / `hashProgress` / `cancelHash` / `pickFiles`（CJS 内独立 CRC32 副本 + HASH_JOBS） |
| Modify | `src/utils/services-mock.js` | 浏览器降级：`hashFile({ name, bytes, algos, crc32 })` 内存 jobId + WebCrypto/md5/CRC32 |
| Create | `src/tools/ascii/index.vue` | ASCII 工具页（双向页签 + 全表） |
| Create | `src/tools/file-hash/index.vue` | 文件哈希工具页（列表/勾选/进度/取消/结果） |
| Modify | `src/icons.js`、`src/tools/index.js`、`public/plugin.json`、`public/preload.js` | 注册双工具 + 白名单 22→24 + MAX 24→28 |
| Modify | `docs/PRD.md`、`CHANGELOG.md`、`README.md`、`docs/测试清单.md`、`docs/发布材料.md`、`docs/迭代计划.md` | 文档同步 |
| Modify | `tests/mockData.spec.js`、`tests/fileHash.spec.js`（新）、`tests/ascii.spec.js`（新） | 测试 |

---

### Task 1: CRC32 与文件哈希纯函数 `convert/fileHash.js`

**Files:**
- Create: `src/utils/convert/fileHash.js`
- Create: `tests/fileHash.spec.js`

- [ ] **Step 1: 写失败测试**（新建 `tests/fileHash.spec.js`）

```js
import { describe, expect, test } from 'vitest'
import { bytesFmt, crc32Finish, crc32Init, crc32Update, FORMAT_ALGOS } from '../src/utils/convert/fileHash.js'

const enc = (s) => new TextEncoder().encode(s)

describe('fileHash 纯函数（R2.4）', () => {
  test('CRC32 标准向量：123456789 → cbf43926', () => {
    let reg = crc32Init()
    reg = crc32Update(reg, enc('123456789'))
    expect(crc32Finish(reg)).toBe('cbf43926')
  })

  test('CRC32 空输入 → 00000000；大小写敏感（ABC vs abc 不同）', () => {
    let r1 = crc32Init()
    r1 = crc32Update(r1, enc(''))
    expect(crc32Finish(r1)).toBe('00000000')
    const of = (s) => {
      let reg = crc32Init()
      reg = crc32Update(reg, enc(s))
      return crc32Finish(reg)
    }
    expect(of('ABC')).not.toBe(of('abc'))
  })

  test('增量 update 与一次性 update 等价（任意切块边界）', () => {
    const data = enc('The quick brown fox jumps over the lazy dog 0123456789')
    let once = crc32Init()
    once = crc32Update(once, data)
    let split = crc32Init()
    split = crc32Update(split, data.slice(0, 7))
    split = crc32Update(split, data.slice(7, 20))
    split = crc32Update(split, data.slice(20))
    expect(crc32Finish(split)).toBe(crc32Finish(once))
  })

  test('FORMAT_ALGOS 与 preload ALGOS + crc32 对齐', () => {
    expect(FORMAT_ALGOS).toEqual(['md5', 'sha1', 'sha256', 'sha512', 'crc32'])
  })

  test('bytesFmt：B / KB / MB / GB 换算（1024 进制，一位小数去尾零）', () => {
    expect(bytesFmt(0)).toBe('0 B')
    expect(bytesFmt(512)).toBe('512 B')
    expect(bytesFmt(2048)).toBe('2 KB')
    expect(bytesFmt(1536)).toBe('1.5 KB')
    expect(bytesFmt(5 * 1024 * 1024)).toBe('5 MB')
    expect(bytesFmt(2 * 1024 * 1024 * 1024)).toBe('2 GB')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run tests/fileHash.spec.js`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `src/utils/convert/fileHash.js`**

```js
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
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run tests/fileHash.spec.js`
Expected: PASS（5 tests）

- [ ] **Step 5: 提交**

```bash
git add src/utils/convert/fileHash.js tests/fileHash.spec.js
git commit -m "feat(hash): CRC32 表驱动纯函数与文件大小格式化（标准向量/增量等价钉死）"
```

---

### Task 2: ASCII 码表纯函数 `convert/ascii.js`

**Files:**
- Create: `src/utils/convert/ascii.js`
- Create: `tests/ascii.spec.js`

- [ ] **Step 1: 写失败测试**（新建 `tests/ascii.spec.js`）

```js
import { describe, expect, test } from 'vitest'
import { ASCII_TABLE, CTRL_NAMES, parseCodePoints, textToAsciiRows } from '../src/utils/convert/ascii.js'

describe('ascii 纯函数（R2.3）', () => {
  test('CTRL_NAMES：33 个控制助记（0–31 + 127）+ SP', () => {
    expect(CTRL_NAMES[0]).toBe('NUL')
    expect(CTRL_NAMES[9]).toBe('TAB')
    expect(CTRL_NAMES[10]).toBe('LF')
    expect(CTRL_NAMES[13]).toBe('CR')
    expect(CTRL_NAMES[27]).toBe('ESC')
    expect(CTRL_NAMES[32]).toBe('SP')
    expect(CTRL_NAMES[127]).toBe('DEL')
    expect(Object.keys(CTRL_NAMES).length).toBe(34)
  })

  test('ASCII_TABLE：128 行、dec/hex 对齐、控制行带助记', () => {
    expect(ASCII_TABLE.length).toBe(128)
    expect(ASCII_TABLE[0]).toEqual({ ch: 'NUL', dec: 0, hex: '00', note: 'NUL' })
    expect(ASCII_TABLE[65]).toEqual({ ch: 'A', dec: 65, hex: '41', note: '' })
    expect(ASCII_TABLE[32]).toEqual({ ch: 'SP', dec: 32, hex: '20', note: 'SP' })
    expect(ASCII_TABLE[127]).toEqual({ ch: 'DEL', dec: 127, hex: '7F', note: 'DEL' })
  })

  test('textToAsciiRows：A/控制符/中文三形态（note 区分助记与非 ASCII）', () => {
    const rows = textToAsciiRows('A\n中')
    expect(rows[0]).toEqual({ ch: 'A', dec: 65, hex: '0x41', note: '' })
    expect(rows[1]).toEqual({ ch: 'LF', dec: 10, hex: '0x0A', note: 'LF' })
    expect(rows[2].ch).toBe('中')
    expect(rows[2].dec).toBe(0x4e2d)
    expect(rows[2].hex).toBe('0x4E2D')
    expect(rows[2].note).toBe('非 ASCII')
  })

  test('parseCodePoints：十进制/十六进制混合容错 + 双向往返', () => {
    expect(parseCodePoints('65 0x41 32')).toBe('AA ')
    expect(parseCodePoints('41h, 0x4e2d; 128')).toBe('A中\u0080')
    expect(parseCodePoints('65')).toBe('A')
  })

  test('parseCodePoints：非法 token 报错带位置，超范围报错', () => {
    expect(() => parseCodePoints('65 xyz 66')).toThrow(/第 2 个/)
    expect(() => parseCodePoints('0x110000')).toThrow(/超出/)
    expect(() => parseCodePoints('-5')).toThrow(/第 1 个/)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run tests/ascii.spec.js`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `src/utils/convert/ascii.js`**

```js
/**
 * ASCII 码表纯函数（R2.3，W13）
 * · 控制字符助记（0–31 + 127 = 33 项）+ 空格 SP（0x20 展示需要）
 * · textToAsciiRows：for...of 按码点迭代（含代理对），>0x7F 标注「非 ASCII」
 * · parseCodePoints：十进制/十六进制混合容错（0x 前缀或 h 后缀按十六进制），无效 token 报错带位置
 */

export const CTRL_NAMES = {
  0: 'NUL', 1: 'SOH', 2: 'STX', 3: 'ETX', 4: 'EOT', 5: 'ENQ', 6: 'ACK', 7: 'BEL',
  8: 'BS', 9: 'TAB', 10: 'LF', 11: 'VT', 12: 'FF', 13: 'CR', 14: 'SO', 15: 'SI',
  16: 'DLE', 17: 'DC1', 18: 'DC2', 19: 'DC3', 20: 'DC4', 21: 'NAK', 22: 'SYN',
  23: 'ETB', 24: 'CAN', 25: 'EM', 26: 'SUB', 27: 'ESC', 28: 'FS', 29: 'GS',
  30: 'RS', 31: 'US', 32: 'SP', 127: 'DEL',
}

const hex2 = (n) => n.toString(16).toUpperCase().padStart(2, '0')

/** 0–127 全表（模块级缓存，128 行零成本） */
export const ASCII_TABLE = Array.from({ length: 128 }, (_, dec) => {
  const mnemonic = CTRL_NAMES[dec]
  return {
    ch: mnemonic ?? String.fromCharCode(dec),
    dec,
    hex: hex2(dec),
    note: mnemonic ?? '',
  }
})

/**
 * 文本 → 逐码点对照行。>0x7F 的码点 hex 展示完整码位（如 0x4E2D）并标注「非 ASCII」。
 * @returns {{ ch: string, dec: number, hex: string, note: string }[]}
 */
export function textToAsciiRows(text) {
  const rows = []
  for (const ch of String(text ?? '')) {
    const dec = ch.codePointAt(0)
    const isAscii = dec <= 0x7f
    rows.push({
      ch: isAscii && CTRL_NAMES[dec] ? CTRL_NAMES[dec] : ch,
      dec,
      hex: `0x${dec.toString(16).toUpperCase()}`,
      note: isAscii ? (CTRL_NAMES[dec] ?? '') : '非 ASCII',
    })
  }
  return rows
}

/**
 * 码点序列 → 文本。token 规则：`0x`/`0X` 前缀或 `h`/`H` 后缀按十六进制，否则十进制；
 * 空白 / 逗号 / 分号分隔；无效 token 报错带位置（第 N 个）；码点范围 0–0x10FFFF。
 */
export function parseCodePoints(text) {
  const tokens = String(text ?? '')
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean)
  let out = ''
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    let cp
    if (/^0x[0-9a-f]+$/i.test(token)) cp = parseInt(token.slice(2), 16)
    else if (/^[0-9a-f]+h$/i.test(token)) cp = parseInt(token.slice(0, -1), 16)
    else if (/^\d+$/.test(token)) cp = parseInt(token, 10)
    else throw new Error(`第 ${i + 1} 个「${token}」不是有效码点（支持十进制 / 0x 十六进制 / h 后缀十六进制）`)
    if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff) {
      throw new Error(`第 ${i + 1} 个「${token}」超出码点范围（0 – 0x10FFFF）`)
    }
    out += String.fromCodePoint(cp)
  }
  return out
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run tests/ascii.spec.js`
Expected: PASS（5 tests）

- [ ] **Step 5: 提交**

```bash
git add src/utils/convert/ascii.js tests/ascii.spec.js
git commit -m "feat(ascii): ASCII 码表纯函数（控制助记/全表/混合进制解析带位置报错）"
```

---

### Task 3: preload 桥接（hashFile / hashProgress / cancelHash / pickFiles）+ services-mock

**Files:**
- Modify: `public/preload.js`（CJS：CRC32 副本 + HASH_JOBS + services 四方法）
- Modify: `src/utils/services-mock.js`（浏览器降级）

**桥接口径（落档）**：contextIsolation 下回调不可跨桥，`onProgress` 改为启动/轮询/取消三段式——`hashFile` 同步返回 `{ jobId, size }` 并在 preload 侧后台流式计算；`hashProgress(jobId)` 返回 `{ status, processed, total, pct, error?, algos? }`；`cancelHash(jobId)` 销毁流置 `canceled`。与迭代计划原文的偏差随 Task 6 文档同步进 PRD。

- [ ] **Step 1: preload.js 追加 CJS CRC32 副本与 HASH_JOBS**（放在 `const ALGOS = [...]` 行之后）

```js
/* ---------- CRC32（R2.4）：与 src/utils/convert/fileHash.js 同算法（CJS 侧独立副本，标准向量双侧钉死） ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

/** 后台哈希任务表：jobId → { stream, status, processed, total, pct, error, algos } */
const HASH_JOBS = new Map()
```

- [ ] **Step 2: services 对象内（saveFile 之后）追加四方法**

```js
  /**
   * 文件哈希（R2.4）：同步启动后台流式任务并返回 jobId；进度/结果经 hashProgress 轮询。
   * 多算法一次遍历逐块 update；CRC32 同循环表驱动；进度按整百分比节流。
   * @param {{ filePath: string, algos?: string[], crc32?: boolean }} opts
   *   algos ⊆ ['md5','sha1','sha256','sha512']（node:crypto）；crc32=true 附加 CRC32。
   * @returns {{ jobId: string, size: number }}
   * @throws 路径非法 / 不是文件 / 算法全空
   */
  hashFile(opts) {
    const o = opts && typeof opts === 'object' ? opts : {}
    const filePath = validateDialogPath(o.filePath)
    const algos = Array.isArray(o.algos) ? o.algos.filter((a) => ALGOS.includes(a)) : []
    const wantCrc = o.crc32 === true
    if (!algos.length && !wantCrc) throw new Error('至少勾选一种算法')
    const stat = fs.statSync(filePath)
    if (!stat.isFile()) throw new Error('路径不是文件')
    const jobId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const hashes = {}
    for (const a of algos) hashes[a] = createHash(a)
    const job = {
      stream: null,
      status: 'running',
      processed: 0,
      total: stat.size,
      pct: 0,
      error: '',
      algos: {},
    }
    HASH_JOBS.set(jobId, job)
    let crcReg = 0xffffffff
    let lastPct = -1
    const stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 })
    job.stream = stream
    stream.on('data', (chunk) => {
      for (const a of algos) hashes[a].update(chunk)
      if (wantCrc) {
        for (let i = 0; i < chunk.length; i++) crcReg = CRC_TABLE[(crcReg ^ chunk[i]) & 0xff] ^ (crcReg >>> 8)
      }
      job.processed += chunk.length
      const pct = job.total ? Math.min(100, Math.floor((job.processed / job.total) * 100)) : 100
      if (pct !== lastPct) {
        lastPct = pct
        job.pct = pct
      }
    })
    stream.on('end', () => {
      job.status = 'done'
      job.pct = 100
      for (const a of algos) job.algos[a] = hashes[a].digest('hex')
      if (wantCrc) job.algos.crc32 = ((crcReg ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0')
      HASH_JOBS.delete(jobId)
    })
    stream.on('error', (e) => {
      job.status = HASH_JOBS.has(jobId) ? 'error' : 'canceled'
      job.error = HASH_JOBS.has(jobId) ? `文件读取失败：${e.message}` : '已取消'
      HASH_JOBS.delete(jobId)
    })
    return { jobId, size: stat.size }
  },

  /**
   * 轮询哈希任务状态（启动/轮询/取消三段式的中段）。
   * @returns {{ status: 'running'|'done'|'error'|'canceled'|'missing', processed: number, total: number, pct: number, error: string, algos: Record<string,string> }}
   */
  hashProgress(jobId) {
    const job = HASH_JOBS.get(String(jobId))
    if (!job) return { status: 'missing', processed: 0, total: 0, pct: 100, error: '', algos: {} }
    return {
      status: job.status,
      processed: job.processed,
      total: job.total,
      pct: job.pct,
      error: job.error,
      algos: job.status === 'done' ? job.algos : {},
    }
  },

  /**
   * 取消后台哈希任务（验收项「取消可用」）：销毁读流，status → canceled。
   * @returns {boolean} true = 已取消；false = 任务不存在（可能已完成）
   */
  cancelHash(jobId) {
    const job = HASH_JOBS.get(String(jobId))
    if (!job) return false
    HASH_JOBS.delete(jobId)
    job.status = 'canceled'
    if (job.stream) job.stream.destroy(new Error('已取消'))
    return true
  },

  /**
   * 多选文件对话框（R2.4 文件来源主入口）：返回真实绝对路径数组（拖拽入口见工具页双形态）。
   * @param {{ title?: string }} [opts]
   * @returns {string[]} 用户取消返回空数组
   */
  pickFiles(opts) {
    const o = opts && typeof opts === 'object' ? opts : {}
    if (typeof utools.showOpenDialog !== 'function') throw new Error('当前 uTools 版本不支持文件对话框')
    const picked = utools.showOpenDialog({
      title: typeof o.title === 'string' && o.title.trim() ? o.title.trim() : '选择文件',
      multiSelections: true,
      filters: [{ name: '所有文件', extensions: ['*'] }],
    })
    if (!Array.isArray(picked)) return []
    return picked.map((p) => validateDialogPath(p))
  },
}
```

- [ ] **Step 3: `src/utils/services-mock.js` 追加浏览器降级**（文件末尾追加；CRC32 走 convert/fileHash.js 纯函数，SHA 走 WebCrypto、MD5 走 md5.js）

```js
/* ---------- 文件哈希 mock（R2.4，浏览器调试）：bytes 一次性读 + 逐块喂增量 ---------- */
import { crc32Finish, crc32Init, crc32Update } from '../convert/fileHash.js'

const MOCK_HASH_JOBS = new Map()
let mockJobSeq = 0

async function mockHashBytes(name, bytes, algos, wantCrc) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? [])
  const out = {}
  for (const a of algos) {
    if (a === 'md5') out.md5 = md5Hex(u8)
    else if (a === 'sha1') out.sha1 = [...new Uint8Array(await crypto.subtle.digest('SHA-1', u8))].map((b) => b.toString(16).padStart(2, '0')).join('')
    else if (a === 'sha256') out.sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', u8))].map((b) => b.toString(16).padStart(2, '0')).join('')
    else if (a === 'sha512') out.sha512 = [...new Uint8Array(await crypto.subtle.digest('SHA-512', u8))].map((b) => b.toString(16).padStart(2, '0')).join('')
  }
  if (wantCrc) {
    let reg = crc32Init()
    for (let off = 0; off < u8.length; off += 1 << 20) reg = crc32Update(reg, u8.slice(off, off + (1 << 20)))
    out.crc32 = crc32Finish(reg)
  }
  return { name, size: u8.length, algos: out }
}

export const mockFileHash = {
  /** 浏览器降级：filePath 不可用，页面传 { name, bytes, algos, crc32 } */
  hashFile(opts) {
    const o = opts && typeof opts === 'object' ? opts : {}
    const jobId = `mock-${++mockJobSeq}`
    MOCK_HASH_JOBS.set(jobId, { status: 'running', name: String(o.name ?? ''), bytes: o.bytes ?? null, algos: Array.isArray(o.algos) ? o.algos : [], crc32: o.crc32 === true })
    return { jobId, size: o.bytes ? (o.bytes.byteLength ?? o.bytes.length ?? 0) : 0 }
  },
  async hashProgress(jobId) {
    const job = MOCK_HASH_JOBS.get(String(jobId))
    if (!job) return { status: 'missing', processed: 0, total: 0, pct: 100, error: '', algos: {} }
    if (job.status === 'running') {
      const r = await mockHashBytes(job.name, job.bytes, job.algos, job.crc32)
      MOCK_HASH_JOBS.set(jobId, { status: 'done', result: r })
    }
    if (job.status === 'done') {
      const r = job.result
      return { status: 'done', processed: r.size, total: r.size, pct: 100, error: '', algos: r.algos }
    }
    return { status: job.status, processed: 0, total: 0, pct: 0, error: job.error ?? '', algos: {} }
  },
  cancelHash(jobId) {
    return MOCK_HASH_JOBS.delete(String(jobId))
  },
  /** 浏览器无宿主对话框：由页面走 <input type="file">（多选），此方法仅占位保持接口一致 */
  pickFiles() {
    return []
  },
}
```

> 实现注记：services-mock.js 的聚合方式（mock 侧对象 `mockFileHash`）需与 `src/utils/utools.js` 的 services 装配方式对齐——**先读 utools.js 确认 services mock 的挂载形态**（是整体对象替换还是逐方法合并），按现状保持一致；`md5Hex` 已由该文件头部 import（确认签名 `md5Hex(u8)` 接受 Uint8Array，若仅接受字符串则改用 `md5Hex(String.fromCharCode(...))` 分段拼接或按 md5.js 实际 API 适配，报告披露）。

- [ ] **Step 4: 验证 + 提交**

Run: `npm run audit && npm test`
Expected: audit 全过（本任务不动 UI 与注册表，check-imports 若扫描 preload.js 需通过）、560+2? — 本任务无新增 vitest（preload CJS 桥接不在 vitest 直测范围，走 Task 6 build + 真机；mock 逻辑由既有 import 链覆盖编译）。Expected: `npm test` 561 passed | 1 skipped 不回归。

```bash
git add public/preload.js src/utils/services-mock.js
git commit -m "feat(hash): preload 文件哈希桥接（流式多算法一次遍历/CRC32/启动-轮询-取消三段式）+ 浏览器 mock"
```

---

### Task 4: ASCII 工具页 `src/tools/ascii/index.vue`

**Files:**
- Create: `src/tools/ascii/index.vue`

- [ ] **Step 1: 创建完整工具页**（逐字照抄）

```vue
<script setup>
/**
 * ASCII 码表（PRD 4.3.12 / R2.3）
 * 双向：文本 → 码点对照表（字符/十进制/十六进制/助记·非 ASCII 徽标）；码点 → 文本（混合进制容错）
 * 默认展示 0–127 全表查询
 */
import { computed, ref } from 'vue'
import Icon from '../../components/Icon.vue'
import { ASCII_TABLE, parseCodePoints, textToAsciiRows } from '../../utils/convert/ascii.js'
import { copyText } from '../../utils/clipboard.js'
import { useHistRecorder } from '../../utils/histRecorder.js'
import { useMainResult } from '../../utils/mainResult.js'

const tab = ref('text') // text（文本→码点）| table（全表）| codes（码点→文本）
const input = ref('')
const codesInput = ref('A 0x41 0x4E2D')
const codesError = ref('')

const tabs = [
  { id: 'text', label: '文本 → 码点' },
  { id: 'table', label: '0–127 全表' },
  { id: 'codes', label: '码点 → 文本' },
]

const rows = computed(() => (tab.value === 'text' ? textToAsciiRows(input.value) : []))
const codesOut = computed(() => {
  if (tab.value !== 'codes') return ''
  try {
    codesError.value = ''
    return parseCodePoints(codesInput.value)
  } catch (e) {
    codesError.value = e.message
    return ''
  }
})

const tableText = computed(() =>
  ASCII_TABLE.map((r) => `${r.dec.toString().padStart(3)}  0x${r.hex}  ${r.note || r.ch}`).join('\n'),
)

/* Ctrl+Enter：文本模式复制码点 CSV；码点模式复制结果文本 */
useMainResult(() => {
  if (tab.value === 'text') return { value: rows.value.map((r) => `${r.ch},${r.dec},0x${r.hex.replace('0x', '')}`).join('\n'), label: '码点表（CSV）' }
  if (tab.value === 'codes') return { value: codesOut.value, label: '码点解析结果' }
  return { value: tableText.value, label: 'ASCII 全表' }
})

useHistRecorder('ascii', input, (v) => {
  const rows2 = textToAsciiRows(v)
  if (!rows2.length) return ''
  const r = rows2[0]
  return `${v.slice(0, 60)} → ${r.ch} ${r.dec} ${r.hex}`.slice(0, 200)
})
</script>

<template>
  <div class="tool-body">
    <div class="block ascii-controls">
      <div class="seg" role="group" aria-label="页签">
        <button v-for="t in tabs" :key="t.id" type="button" :aria-pressed="tab === t.id" @click="tab = t.id">
          {{ t.label }}
        </button>
      </div>
    </div>

    <div v-if="tab === 'text'" class="block">
      <div class="field-row">
        <label for="asciiInput" class="grow" style="font-size: var(--fs-12); color: var(--muted)">输入文本（逐码点对照，超范围字符标注非 ASCII）</label>
        <button type="button" class="btn btn--ghost" @click="copyText(rows.map((r) => `${r.ch},${r.dec},0x${r.hex.replace('0x', '')}`).join('\n'), '码点表（CSV）')">
          <Icon name="copy" size="sm" />复制 CSV
        </button>
      </div>
      <textarea
        id="asciiInput"
        v-model="input"
        class="input"
        style="height: 88px; padding: 8px 10px; resize: vertical"
        placeholder="输入任意文本，如：A9 中"
      ></textarea>
    </div>

    <div v-if="tab === 'codes'" class="block">
      <div class="field-row">
        <label for="asciiCodes" class="grow" style="font-size: var(--fs-12); color: var(--muted)">码点序列（十进制 / 0x 十六进制 / h 后缀，空白逗号分号分隔）</label>
      </div>
      <input id="asciiCodes" v-model="codesInput" class="input" style="height: 32px; padding: 0 10px" type="text" spellcheck="false" />
      <div v-if="codesError" class="field-row" style="color: var(--danger, #e5484d); font-size: var(--fs-12)">{{ codesError }}</div>
    </div>

    <div class="block block--fill">
      <div class="block-head">
        <span>{{ tab === 'text' ? '码点对照' : tab === 'table' ? 'ASCII 0–127 全表' : '解析结果' }}</span>
        <span v-if="tab === 'text'" class="tag">{{ rows.length }} 个码点</span>
        <span class="grow"></span>
        <button v-if="tab === 'table'" type="button" class="btn btn--ghost" @click="copyText(tableText, 'ASCII 全表')">
          <Icon name="copy" size="sm" />复制全表
        </button>
        <button v-else-if="tab === 'codes'" type="button" class="btn btn--ghost" @click="copyText(codesOut, '码点解析结果')">
          <Icon name="copy" size="sm" />复制结果
        </button>
      </div>
      <div class="pane">
        <div v-if="tab === 'text'" class="pane-scroll">
          <div v-for="(r, i) in rows" :key="i" class="urow">
            <span class="urow-no" aria-hidden="true">{{ i + 1 }}</span>
            <code class="ascii-ch">{{ r.ch }}</code>
            <code class="ascii-dec">{{ r.dec }}</code>
            <code class="ascii-hex">{{ r.hex }}</code>
            <span v-if="r.note" class="tag" :class="{ 'tag--warn': r.note === '非 ASCII' }">{{ r.note }}</span>
            <span class="grow"></span>
            <button type="button" class="icon-btn" :aria-label="`复制第 ${i + 1} 行`" title="复制" @click="copyText(`${r.ch} ${r.dec} 0x${r.hex.replace('0x', '')}`, `第 ${i + 1} 行`)">
              <Icon name="copy" size="sm" />
            </button>
          </div>
        </div>
        <div v-else-if="tab === 'table'" class="pane-scroll">
          <pre class="ascii-table">{{ tableText }}</pre>
        </div>
        <div v-else class="pane-scroll">
          <pre class="ascii-table">{{ codesOut }}</pre>
        </div>
        <div class="pane-foot">码点范围 0–0x10FFFF；超范围字符按 Unicode 码位展示并标注「非 ASCII」</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ascii-controls {
  gap: var(--sp-10);
}
.ascii-ch {
  min-width: 56px;
}
.ascii-dec {
  min-width: 64px;
}
.ascii-hex {
  min-width: 88px;
}
.ascii-table {
  margin: 0;
  padding: var(--sp-10);
  font-family: monospace;
  font-size: var(--fs-12);
  line-height: 1.6;
  white-space: pre;
}
</style>
```

> 实现注记：① `tag--warn` 类若 main.css 无定义，删除该绑定（tag 样式已够用）或在本文件 scoped 补 `.tag--warn { color: var(--warn, #f5a623); }`——**先 grep main.css 确认**，以存在为准；② `var(--danger, …)` 同理（读 main.css 确认错误色令牌名，用实际存在的变量，无则用字面色并在报告披露）；③ `useHistRecorder` 的 watch 在 input 变化防抖 1s 后记录——历史记录采用解析器惯例（cron 同款）。

- [ ] **Step 2: 静态审计**

Run: `node scripts/check-css-classes.js && node scripts/check-imports.js`
Expected: 通过

- [ ] **Step 3: 提交**

```bash
git add src/tools/ascii/index.vue
git commit -m "feat(ascii): ASCII 码表工具页（双向对照/全表查询/非 ASCII 标注）"
```

---

### Task 5: 文件哈希工具页 `src/tools/file-hash/index.vue`

**Files:**
- Create: `src/tools/file-hash/index.vue`

- [ ] **Step 1: 创建完整工具页**（逐字照抄）

```vue
<script setup>
/**
 * 文件哈希（PRD 4.3.11 / R2.4 核心，W13）
 * 多选文件（对话框 + 拖拽尽力）× 五算法勾选（默认 MD5）× 流式进度 + 取消/重算
 * hex 小写恒定；启动/轮询/取消三段式桥接（contextIsolation 不可跨回调）
 */
import { computed, onUnmounted, ref } from 'vue'
import Icon from '../../components/Icon.vue'
import { bytesFmt, FORMAT_ALGOS } from '../../utils/convert/fileHash.js'
import { copyText } from '../../utils/clipboard.js'
import { services, inUtoolsEnv } from '../../utils/utools.js'
import { useHistRecorder } from '../../utils/histRecorder.js'
import { useMainResult } from '../../utils/mainResult.js'

const ALGO_LABELS = [
  { id: 'md5', label: 'MD5' },
  { id: 'sha1', label: 'SHA-1' },
  { id: 'sha256', label: 'SHA-256' },
  { id: 'sha512', label: 'SHA-512' },
  { id: 'crc32', label: 'CRC32' },
]

const files = ref([]) // { name, path?, bytes?, size, jobId?, status, pct, processed, algos, error }
const selected = ref(['md5']) // 算法勾选，默认仅 MD5
const dragging = ref(false)
const running = computed(() => files.value.some((f) => f.status === 'running'))

const fileBridge = inUtoolsEnv ? services : services.mockFileHashFallback ?? services

/** 桥接适配：uTools 走 services.hashFile/pickFiles；浏览器走 services-mock（utools.js 装配） */
function bridge() {
  return services
}

async function pickFiles() {
  try {
    if (inUtoolsEnv) {
      const paths = services.pickFiles({ title: '选择要计算哈希的文件' })
      addPaths(paths)
    } else {
      fileInputEl.value?.click()
    }
  } catch (e) {
    toastError(e)
  }
}

const fileInputEl = ref(null)

function onFileInputChange(e) {
  const fl = e.target.files || []
  for (const f of fl) addBrowserFile(f)
  e.target.value = ''
}

async function addBrowserFile(f) {
  const bytes = await f.arrayBuffer()
  addEntry({ name: f.name, bytes, size: f.size })
}

/** 拖拽尽力：uTools 内 webUtils.getPathForFile / File.path；浏览器走 bytes */
async function onDrop(e) {
  dragging.value = false
  const fl = e.dataTransfer?.files
  if (!fl || !fl.length) return
  for (const f of fl) {
    const path = uToolsPathOf(f)
    if (inUtoolsEnv && path) addEntry({ name: f.name, path, size: f.size })
    else await addBrowserFile(f)
  }
}

function uToolsPathOf(f) {
  try {
    if (typeof window !== 'undefined') {
      const w = window
      if (w.electron?.webUtils?.getPathForFile) return w.electron.webUtils.getPathForFile(f)
    }
    return typeof f.path === 'string' && f.path ? f.path : ''
  } catch (err) {
    return ''
  }
}

function addPaths(paths) {
  for (const p of paths || []) {
    const name = p.replace(/[\\/]+$/, '').split(/[\\/]/).pop()
    addEntry({ name, path: p, size: null })
  }
}

function addEntry({ name, path, bytes, size }) {
  files.value.push({
    key: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    path: path ?? '',
    bytes: bytes ?? null,
    size: size ?? 0,
    jobId: '',
    status: 'pending', // pending | running | done | error | canceled
    pct: 0,
    processed: 0,
    algos: {},
    error: '',
  })
}

function removeFile(idx) {
  const f = files.value[idx]
  if (f.status === 'running') services.cancelHash(f.jobId)
  files.value.splice(idx, 1)
}

function toggleAlgo(id) {
  const i = selected.value.indexOf(id)
  if (i >= 0) selected.value.splice(i, 1)
  else selected.value.push(id)
}

function selectAllAlgos() {
  selected.value = FORMAT_ALGOS.slice()
}

function clearAlgos() {
  selected.value = []
}

async function hashOne(f) {
  f.status = 'running'
  f.pct = 0
  f.processed = 0
  f.algos = {}
  f.error = ''
  try {
    const started = inUtoolsEnv
      ? services.hashFile({ filePath: f.path, algos: selected.value.filter((a) => a !== 'crc32'), crc32: selected.value.includes('crc32') })
      : services.hashFile({ name: f.name, bytes: f.bytes, algos: selected.value.filter((a) => a !== 'crc32'), crc32: selected.value.includes('crc32') })
    f.jobId = started.jobId
    f.size = started.size || f.size
    poll(f)
  } catch (e) {
    f.status = 'error'
    f.error = e.message
  }
}

const timers = new Map()

function poll(f) {
  const tick = async () => {
    if (f.status !== 'running') return
    try {
      const r = await services.hashProgress(f.jobId)
      f.pct = r.pct
      f.processed = r.processed
      if (r.status === 'done') {
        f.status = 'done'
        f.algos = r.algos
        return
      }
      if (r.status === 'error' || r.status === 'canceled' || r.status === 'missing') {
        f.status = r.status === 'canceled' ? 'canceled' : 'error'
        f.error = r.error || '任务不存在'
        return
      }
    } catch (err) {
      f.status = 'error'
      f.error = err.message
      return
    }
    timers.set(f.key, setTimeout(tick, 200))
  }
  tick()
}

async function startAll() {
  if (!selected.value.length) {
    copyText('', '')
    return
  }
  for (const f of files.value) await hashOne(f)
  recordOnce()
}

function cancelAll() {
  for (const f of files.value) {
    if (f.status === 'running') {
      services.cancelHash(f.jobId)
      f.status = 'canceled'
    }
  }
}

const doneCount = computed(() => files.value.filter((f) => f.status === 'done').length)
const totalPct = computed(() => {
  const n = files.value.length
  return n ? Math.round(files.value.reduce((s, f) => s + f.pct, 0) / n) : 0
})

const resultText = computed(() =>
  files.value
    .filter((f) => f.status === 'done')
    .map((f) => {
      const lines = [`# ${f.name}（${bytesFmt(f.size)}）`]
      for (const [a, hex] of Object.entries(f.algos)) lines.push(`${a}: ${hex}`)
      return lines.join('\n')
    })
    .join('\n\n'),
)

useMainResult(() => ({ value: resultText.value, label: '文件哈希结果' }))

let histTimer = null
function recordOnce() {
  clearTimeout(histTimer)
  histTimer = setTimeout(() => {
    const first = files.value.find((f) => f.status === 'done')
    if (!first) return
    const md5 = first.algos.md5 ?? ''
    recordHistory('file-hash', `${files.value.length} 个文件`, `${first.name}: ${md5}`.slice(0, 200))
  }, 1000)
}

function toastError(e) {
  import('../../utils/toast.js').then((m) => m.toast(e.message))
}

onUnmounted(() => {
  for (const t of timers.values()) clearTimeout(t)
  timers.clear()
  if (running.value) cancelAll()
})
</script>

<template>
  <div class="tool-body">
    <div class="block fh-controls">
      <div class="field-row">
        <button type="button" class="btn primary" @click="pickFiles">
          <Icon name="grid" size="sm" />选择文件
        </button>
        <span
          class="fh-drop"
          :class="{ 'is-drag': dragging, 'fh-drop--off': !inUtoolsEnv }"
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop.prevent="onDrop"
        >
          拖拽文件到此处（多选）
        </span>
        <span class="grow"></span>
        <button v-if="running" type="button" class="btn" @click="cancelAll">
          <Icon name="x" size="sm" />取消全部
        </button>
        <button v-else type="button" class="btn" :disabled="!files.length" @click="startAll">
          <Icon name="swap" size="sm" />计算 / 重算
        </button>
      </div>
      <div class="field-row">
        <div class="seg seg--wrap" role="group" aria-label="算法">
          <button
            v-for="a in ALGO_LABELS"
            :key="a.id"
            type="button"
            :aria-pressed="selected.includes(a.id)"
            @click="toggleAlgo(a.id)"
          >
            {{ a.label }}
          </button>
        </div>
        <span class="grow"></span>
        <button type="button" class="btn btn--ghost" @click="selectAllAlgos">全选</button>
        <button type="button" class="btn btn--ghost" @click="clearAlgos">清空</button>
        <span class="tag">默认仅 MD5</span>
      </div>
      <div v-if="files.length" class="field-row">
        <span class="tag">{{ files.length }} 个文件 · 完成 {{ doneCount }} · 总进度 {{ totalPct }}%</span>
      </div>
    </div>

    <div class="block block--fill">
      <div class="block-head">
        <span>文件与结果</span>
        <span class="grow"></span>
        <button v-if="resultText" type="button" class="btn btn--ghost" @click="copyText(resultText, '文件哈希结果')">
          <Icon name="copy" size="sm" />复制全部
        </button>
      </div>
      <div class="pane">
        <div v-if="!files.length" class="pane-scroll fh-empty">选择或拖入文件后开始计算；大文件（GB 级）流式计算不占内存</div>
        <div v-else class="pane-scroll">
          <div v-for="(f, i) in files" :key="f.key" class="fh-file">
            <div class="field-row">
              <span class="urow-no" aria-hidden="true">{{ i + 1 }}</span>
              <code class="fh-name" :title="f.path || f.name">{{ f.name }}</code>
              <span class="tag">{{ bytesFmt(f.size) }}</span>
              <span class="grow"></span>
              <button type="button" class="icon-btn" :aria-label="`移除 ${f.name}`" title="移除" @click="removeFile(i)">
                <Icon name="x" size="sm" />
              </button>
            </div>
            <div v-if="f.status === 'running'" class="fh-progress" role="progressbar" :aria-valuenow="f.pct" aria-valuemin="0" aria-valuemax="100">
              <div class="fh-bar" :style="{ width: f.pct + '%' }"></div>
            </div>
            <div v-if="f.status === 'running'" class="tag">{{ f.pct }}% · {{ bytesFmt(f.processed) }} / {{ bytesFmt(f.size) }}</div>
            <div v-if="f.status === 'done'" class="fh-algos">
              <div v-for="(hex, a) in f.algos" :key="a" class="field-row fh-algo-row">
                <span class="tag">{{ a.toUpperCase() }}</span>
                <code class="fh-hex">{{ hex }}</code>
                <span class="grow"></span>
                <button type="button" class="icon-btn" :aria-label="`复制 ${a}`" title="复制" @click="copyText(hex, a.toUpperCase())">
                  <Icon name="copy" size="sm" />
                </button>
              </div>
            </div>
            <div v-if="f.status === 'error'" class="tag" style="color: var(--danger, #e5484d)">{{ f.error }}</div>
            <div v-if="f.status === 'canceled'" class="tag">已取消</div>
          </div>
        </div>
        <div class="pane-foot">大文件流式计算不整读内存；与 certutil / shasum 结果一致（真机走查项）；hex 恒小写</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fh-controls {
  gap: var(--sp-10);
}
.seg--wrap {
  flex-wrap: wrap;
}
.fh-drop {
  border: 1.5px dashed var(--border, #8886);
  border-radius: 8px;
  padding: 6px 14px;
  font-size: var(--fs-12);
  color: var(--muted);
}
.fh-drop.is-drag {
  color: var(--fg, inherit);
  border-color: currentColor;
}
.fh-file {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border, #8884);
}
.fh-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fh-progress {
  height: 6px;
  border-radius: 3px;
  background: var(--border, #8884);
  overflow: hidden;
}
.fh-bar {
  height: 100%;
  background: currentColor;
  transition: width 120ms ease;
}
.fh-algos {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.fh-hex {
  user-select: text;
  word-break: break-all;
}
.fh-empty {
  padding: var(--sp-10);
  color: var(--muted);
  font-size: var(--fs-12);
}
</style>
```

> 实现注记（**逐条落实并披露**）：① 本页存在跨桥不确定性——`services` 装配形态、`inUtoolsEnv` 导出、浏览器侧 mockFileHashFallback 的挂载，全部以 `src/utils/utools.js` 现状为准适配（先读后写）；② `recordHistory` 需从 `../../utils/db.js` import（模板代码中 recordOnce 使用了它——**在 import 区补** `import { recordHistory } from '../../utils/db.js'`，上面 import 区遗漏了它，落实时补上）；③ `copyText('', '')` 空算法守卫改为直接 `return`（空勾选时不弹 toast，语义为「请先勾选算法」——可改为 toast 提示，用既有 toast 工具，二选一披露）；④ `toastError` 的动态 import 是为了不额外引全局依赖——若 main.css/toast 已全局可用，改为顶部静态 import `{ toast }`（与 file-b64 先例一致）；⑤ CSS 变量 `--border/--fg/--danger/--warn` 名以 main.css 实际令牌为准（grep 确认，无则用 scoped 字面色兜底）；⑥ 拖拽 `webUtils` 双形态真机走查确认，浏览器开发环境走 bytes 降级。

- [ ] **Step 2: 静态审计**

Run: `node scripts/check-css-classes.js && node scripts/check-imports.js && node scripts/check-payload-hooks.js`
Expected: 通过（新 class 全部有 scoped 定义）

- [ ] **Step 3: 提交**

```bash
git add src/tools/file-hash/index.vue
git commit -m "feat(hash): 文件哈希工具页（多选/五算法勾选/流式进度/取消重算）"
```

---

### Task 6: 注册双工具 + 白名单扩容 + 全量 check

**Files:**
- Modify: `src/icons.js`（ascii + file-hash 两枚）
- Modify: `src/tools/index.js`（两条目）
- Modify: `public/plugin.json`（两 feature）
- Modify: `public/preload.js`（白名单 + 2 id + MAX 24→28）

- [ ] **Step 1: `src/icons.js`** 追加两枚（pipette/dice 之后，24 网格单线风格）：

```js
  ascii: '<path d="M6.5 18L11 5.5h1.5L17 18M8.2 14.2h6.4M17.5 18l3-8.5"/><rect x="4" y="4" width="4.5" height="4.5" rx="1"/>',
  'file-hash': '<path d="M6 3.5h7L18.5 9v3M6 3.5A2.5 2.5 0 0 0 3.5 6v12A2.5 2.5 0 0 0 6 20.5h4"/><path d="M13 3.5V9h5.5"/><path d="M14.5 15.5l2 2 4-4.5"/><circle cx="18.5" cy="16.5" r="4.5"/><path d="M18.5 14.5v4M16.5 16.5h4"/>',
```

> 图标几何为初稿，实现者可按 24 网格单线风格微调 path（报告披露），不强制逐字。

- [ ] **Step 2: `src/tools/index.js`** import 区追加 + tools 数组末尾（mock-data 之后）追加两条目：

```js
import AsciiTool from './ascii/index.vue'
import FileHashTool from './file-hash/index.vue'
```

```js
  {
    id: 'ascii',
    code: 'ascii',
    name: 'ASCII 码表',
    description: '字符 ↔ 码点双向对照，0–127 全表查询，控制字符助记',
    icon: 'ascii',
    category: 'text',
    priority: 'P1',
    cmds: ['ascii', 'ASCII码表', '码表', 'ASCII对照', 'ASCII表'],
    keywords: 'ascii 码表 对照 码点 控制字符',
    component: AsciiTool,
  },
  {
    id: 'file-hash',
    code: 'file-hash',
    name: '文件哈希',
    description: '文件 MD5 / SHA / CRC32 流式计算，支持大文件与多选',
    icon: 'file-hash',
    category: 'codec',
    priority: 'P1',
    cmds: ['文件哈希', '文件校验', '文件MD5', '校验', 'filehash'],
    keywords: '文件哈希 校验 md5 sha crc32 大文件',
    component: FileHashTool,
  },
```

- [ ] **Step 3: `public/plugin.json`** features 末尾追加两 feature：

```json
    {
      "code": "ascii",
      "description": "ASCII 码表：字符与码点双向对照，控制字符助记",
      "cmds": ["ascii", "ASCII码表", "码表", "ASCII对照", "ASCII表"]
    },
    {
      "code": "file-hash",
      "description": "文件哈希：MD5 / SHA / CRC32 流式计算，大文件与多选",
      "cmds": ["文件哈希", "文件校验", "文件MD5", "校验", "filehash"]
    }
```

- [ ] **Step 4: `public/preload.js`** HISTORY_TOOL_IDS 追加 `'ascii', 'file-hash'`；`MAX_HISTORY_TOOLS = 24` → `28`（行尾注释同步「工具总数 24，余量 4」）。

- [ ] **Step 5: 全量验证**

Run: `npm run check`
Expected: 全绿（validate-plugin features[23]/[24]；check-history-whitelist `24 个工具与 preload 历史白名单一致（容量 28）`；build 含两新页面）

Run: `npm test`
Expected: 561+5+1 = 567 passed | 1 skipped（W12 基线 561 + fileHash 5 + ascii 5 + 护栏 1？——**以实际累计为准**：fileHash.spec 5 + ascii.spec 5 = +10，应为 571 passed | 1 skipped；如实记录）

- [ ] **Step 6: 提交**

```bash
git add src/icons.js src/tools/index.js public/plugin.json public/preload.js
git commit -m "feat: 注册 ASCII 码表与文件哈希（第 23/24 工具，历史白名单扩容 28）"
```

---

### Task 7: 文档同步（六文件）

**Files:**
- Modify: `docs/PRD.md`、`CHANGELOG.md`、`README.md`、`docs/测试清单.md`、`docs/发布材料.md`、`docs/迭代计划.md`

- [ ] **Step 1: `docs/PRD.md`**：修订记录追加（版本号按实际序列顺延，上一行为 v1.8 则本行 v1.9；列结构含修订人 GLM（AI 协作））：

```markdown
| v1.9 | 2026-12-05 | W13 交付：R2.3 ASCII 码表（新工具）+ R2.4 文件哈希核心（新工具）——§4.1 树新增两节点、新增 §4.3.11/§4.3.12；工具数 22 → 24；历史白名单扩容 24 → 28；hashFile 三段式桥接口径落档 |
```

§4.1 树「文本与生成」追加 ASCII 码表节点、「编解码」块追加文件哈希节点（仿既有节点写法）。

新增两节（置于 §4.3.10 之后）：

```markdown
#### 4.3.11 文件哈希（R2.4 核心，W13）

- 定位：文件校验和流式计算；归「编解码」分类（P1，icon file-hash）；
- 五算法勾选（默认仅 MD5，全选/清空）：MD5 / SHA-1 / SHA-256 / SHA-512（node:crypto）+ CRC32（表驱动，标准向量 '123456789' → cbf43926）；
- 文件来源：对话框多选（preload pickFiles，宿主 showOpenDialog）+ 拖拽尽力（webUtils.getPathForFile / File.path 双形态，不可用置灰）；
- 流式：fs.createReadStream 1 MiB 分块、多算法一次遍历逐块 update；进度整百分比节流；取消/重算可用（preload cancelHash 销毁流）；
- 桥接口径（落档）：contextIsolation 下回调不可跨桥，迭代计划 onProgress 回调签名落地为「hashFile 启动返回 jobId → hashProgress 轮询 → cancelHash 取消」三段式；
- hex 小写恒定（与文本哈希工具一致）；与 certutil / shasum 真机对拍为走查项；
- 多文件对比视图（相同/不同分组高亮、一键筛重复）属 W14 范围。

#### 4.3.12 ASCII 码表（R2.3，W13）

- 定位：字符 ↔ 码点双向对照；归「文本生成」分类（P1，icon ascii）；
- 三页签：文本 → 码点（逐码点对照：字符/十进制/0x 十六进制/助记·非 ASCII 徽标）、0–127 全表查询（控制字符 33 助记 + SP）、码点 → 文本（十进制 / 0x 前缀 / h 后缀混合容错，无效 token 报错带位置，范围 0–0x10FFFF）；
- 超 0x7F 字符按 Unicode 码位展示并标注「非 ASCII」（不跳过不报错，产品决策 2026-12-05）；
- 交互：对照表逐行复制 / CSV 复制 / 全表复制；历史按解析器惯例（输入文本 → 首行对照摘要）。
```

- [ ] **Step 2: `CHANGELOG.md`** `[1.3.0] - 未发布` 段「### 新增」末尾追加两条：

```markdown
- 新工具「ASCII 码表」（R2.3）：文本 → 码点逐字符对照（字符 / 十进制 / 十六进制），码点 → 文本
  反向解析（十进制 / 0x / h 后缀混合容错，无效输入报错带位置）；内置 0–127 全表查询，
  控制字符显示助记名（NUL / ESC / DEL 等 33 项 + SP）；超范围字符按 Unicode 码位展示并标注「非 ASCII」。
- 新工具「文件哈希」（R2.4 核心）：文件 MD5 / SHA-1 / SHA-256 / SHA-512 / CRC32 批量流式计算——
  GB 级大文件分块读取不整读内存；算法自由勾选（默认仅 MD5，支持全选 / 清空）；对话框多选 +
  拖拽双入口；实时进度（百分比 / 已算 / 总量）与取消 / 重算；hex 小写恒定；
  大文件对比视图（分组高亮 / 筛重复）随下批交付。
```

- [ ] **Step 3: `README.md`**：工具一览表追加两行（ASCII 码表 → 文本生成；文件哈希 → 编解码，格式仿相邻行）；全文工具数量 22 → 24（逐处核对）。

- [ ] **Step 4: `docs/测试清单.md`** 末尾追加两节：

```markdown
## ASCII 码表（R2.3，W13）

| 项 | 方法 |
| --- | --- |
| 文本 → 码点 | 输入 `A9 中`：A=65/0x41、9=57/0x39、中=78/0x4E2D + 非 ASCII 徽标 |
| 控制助记 | 输入含换行 → LF；含 Esc 字符 → ESC；0x00 不可输入改由码点反向验证 |
| 码点 → 文本 | `65 0x41 32` → `AA `；`41h, 0x4e2d; 128` → `A中\x80`；`65 xyz 66` 报错「第 2 个」 |
| 全表查询 | 0–127 全表滚动展示；首行 NUL/00、65 行 A/41、末行 DEL/7F |
| 复制链路 | CSV 复制 / 全表复制 / 结果复制 / 逐行复制 / Ctrl+Enter |
| 暗色模式 | 三页签视觉走查 |

## 文件哈希（R2.4 核心，W13）

| 项 | 方法 |
| --- | --- |
| 对拍 | 小文件与 certutil（Windows `certutil -hashfile <f> MD5/SHA256`）对拍；与 shasum（macOS/Linux `sha1sum/sha256sum`）对拍；CRC32 与标准向量文件对拍 |
| 算法勾选 | 默认仅 MD5；全选后五算法同文件一次遍历结果与单独计算一致 |
| 多选与移除 | 对话框多选 3 文件；列表移除不影响已出结果 |
| 流式与进度 | ≥500 MB 文件：进度百分比实时推进、内存占用平稳（任务管理器对照） |
| 取消 / 重算 | 大文件计算中取消立即停止；重算结果一致 |
| 拖拽双形态 | 真机拖拽取路径成功；取不到时入口置灰提示（记录 uTools 版本与 Electron 行为） |
| 历史记录 | 计算后面板出现「N 个文件」条目，output 含首文件 MD5 |
| 大小写 | hex 恒小写（与文本哈希工具一致） |
| 三平台 | Windows / macOS / Linux 真机各走查一遍（竞品「Linux SHA1 失败」事故防线） |
```

- [ ] **Step 5: `docs/发布材料.md`** v1.3.0 草稿段补一句（读现有草稿后追加）：

```markdown
- 新增「ASCII 码表」与「文件哈希」：字符码点双向对照与 0–127 全表查询；文件 MD5 / SHA / CRC32
  流式校验，大文件不占内存，支持多选与取消重算。
```

- [ ] **Step 6: `docs/迭代计划.md`**

① 修订记录追加（版本号按实际顺延）：

```markdown
| v1.19 | 2026-12-05 | W13 交付（提前于排期窗口）：R2.3 ASCII 码表（双向对照/全表/非 ASCII 标注）+ R2.4 文件哈希核心（五算法流式/进度/取消重算/拖拽双形态）——新工具第 23/24 个，历史白名单扩容 28；hashFile 三段式桥接（contextIsolation 回调不可跨桥）落档 PRD；全仓 570+ 单测全绿 + check 全绿。R2.4 多文件对比视图随 W14 |
```

② §10 状态跟踪：R2.3 行 `未开始` → `已完成`（备注 W13 交付）；R2.4 行 `未开始` → `进行中`（备注：核心计算链路 W13 交付，多文件对比视图 W14）。

③ §9 风险表「历史白名单容量」行更新：「已扩容 28（本批 24 工具用满 24，余量 4）」。

- [ ] **Step 7: 提交**

```bash
git add docs/PRD.md CHANGELOG.md README.md docs/测试清单.md docs/发布材料.md docs/迭代计划.md
git commit -m "docs: W13 ASCII 码表与文件哈希核心交付同步（PRD 4.3.11/4.3.12/CHANGELOG/README/测试清单/迭代计划）"
```

---

### Task 8: 终验

- [ ] **Step 1:** `npm test` — 全绿（571 passed | 1 skipped 预期，如实记录）
- [ ] **Step 2:** `npm run check` — 全绿，记录 dist 体积（两新页面 + 数据并入）
- [ ] **Step 3:** `git log --oneline` 梳理 + 报告（真机走查交接：文件哈希对拍/拖拽双形态/三平台 + ASCII 三页签；v1.3.0 定稿跟进项不变）

---

## 自审记录

1. **Spec 覆盖**：spec §2 ascii 三页签/助记/非 ASCII → Task 2+4；§3 五算法/流式/三段式/来源双入口/取消重算 → Task 1+3+5；§4 扩容 28 → Task 6；R2.4 对拍/真机 → Task 7 测试清单；W13/W14 切分（对比视图不在本批）→ 明确不做。
2. **占位符扫描**：Task 3 mock 聚合、Task 4 tag--warn、Task 5 services 装配/recordHistory import/CSS 变量五处为「以实际代码库为准适配」指令，均给出探查方法与两种落地形态，非空泛占位。
3. **类型一致性**：`crc32Init/Update/Finish` 三函数签名在 Task 1 定义、preload CJS 副本同算法不同实现（双侧标准向量钉死）；`hashProgress` 返回 shape 五字段在 Task 3 定义、Task 5 poll 消费一致；注册表/白名单/recordHistory/测试清单五处 `mock-data` 先例的 id 一致性纪律延续到 `ascii`/`file-hash`。
