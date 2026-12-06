/**
 * DevTools Kit · preload 桥接层
 * 规范（docs/技术设计.md §7）：CommonJS；window.services 统一命名空间；
 * 最小暴露原则——仅暴露「业务动作」，禁止透传 fs/path/child_process 等原始对象。
 */
const {
  createHash,
  generateKeyPairSync,
  createPublicKey,
  publicEncrypt,
  privateDecrypt,
  createSign,
  createVerify,
  constants,
} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const ALGOS = ['md5', 'sha1', 'sha256', 'sha512']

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

/* ---------- RSA（R2.8，最小暴露：仅业务动作，密钥/数据均以 PEM / Base64 字符串进出） ---------- */

const RSA_PADDINGS = {
  oaep: constants.RSA_PKCS1_OAEP_PADDING,
  pkcs1: constants.RSA_PKCS1_PADDING,
}
const RSA_HASHES = ['sha1', 'sha256']

function rsaWrap(fn) {
  try {
    return fn()
  } catch (e) {
    const msg = String(e?.message || '')
    // 明文超长是最高频失败场景（OAEP-SHA256/2048 单块上限 190 字节），必须与密钥错误区分开（W4 审查 I-1）
    if (/data too large|too long/i.test(msg)) {
      throw new Error('明文超长：超出当前密钥的单块加密上限（OAEP-SHA256 / RSA-2048 约为 190 字节），请缩短明文、改用 4096 位密钥，或改用 AES 加密')
    }
    throw new Error('RSA 操作失败：密钥格式不正确，或密文 / 填充方式与密钥不匹配')
  }
}

/**
 * 生成 RSA 密钥对（2048/4096；4096 耗时秒级，UI 需先显示 loading 再调用）
 * @returns {{ publicKey: string, privateKey: string }} SPKI PEM / PKCS#8 PEM
 */
function rsaGenerateKeyPair(bits) {
  const modulusLength = Number(bits) === 4096 ? 4096 : 2048
  return rsaWrap(() => {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    })
    return { publicKey, privateKey }
  })
}

/** 基于私钥导出公钥（等价 openssl rsa -pubout） */
function rsaExtractPublic(privatePem) {
  return rsaWrap(() => createPublicKey(String(privatePem)).export({ type: 'spki', format: 'pem' }).toString())
}

/** 公钥加密（OAEP-SHA256 默认 / PKCS#1 v1.5 可选）→ Base64 */
function rsaPublicEncryptDo(publicPem, dataB64, padding) {
  return publicEncrypt(
    {
      key: String(publicPem),
      padding: RSA_PADDINGS[padding] || constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    Buffer.from(String(dataB64 || ''), 'base64'),
  ).toString('base64')
}

/** 私钥解密（对应加密填充）→ Base64（UTF-8 解码由 UI 负责） */
function rsaPrivateDecryptDo(privatePem, cipherB64, padding) {
  return privateDecrypt(
    {
      key: String(privatePem),
      padding: RSA_PADDINGS[padding] || constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    Buffer.from(String(cipherB64 || ''), 'base64'),
  ).toString('base64')
}

/** 私钥签名（SHA-256 / SHA-1，PKCS#1 v1.5）→ Base64；data 为 UTF-8 文本 */
function rsaSignDo(privatePem, data, hash) {
  return createSign(hash).update(String(data ?? ''), 'utf-8').sign(String(privatePem)).toString('base64')
}

/** 公钥验签 → boolean */
function rsaVerifyDo(publicPem, data, sigB64, hash) {
  return createVerify(hash).update(String(data ?? ''), 'utf-8').verify(String(publicPem), String(sigB64 || ''), 'base64')
}

/* ---------- 历史记录文件（插件本地数据目录，不入同步库，官方《数据存储》规范） ---------- */

function historyFile() {
  return path.join(utools.getPluginLocalDataPath(), 'history.json')
}

function readHistory() {
  try {
    const data = JSON.parse(fs.readFileSync(historyFile(), 'utf-8'))
    if (data && typeof data === 'object' && data.version === 1 && data.history) return data
  } catch (e) {
    /* 不存在或损坏 → 返回空结构 */
  }
  return { version: 1, history: {} }
}

function writeHistory(json) {
  const dir = utools.getPluginLocalDataPath()
  fs.mkdirSync(dir, { recursive: true })
  // 原子落盘：先写临时文件再整体替换，写入中途崩溃不会残留半文件（旧文件保持完整，审查 M-5）
  const tmp = historyFile() + '.tmp'
  fs.writeFileSync(tmp, json, 'utf-8')
  fs.renameSync(tmp, historyFile())
}

/* ---------- 历史写入防线（审核建议整改 3）：前端 50 条 / 5000 字符的裁剪不是唯一防线，
   preload 侧按已知 toolId 白名单与长度 / 条数上限兜底校验，异常数据一律拒绝写入，
   避免把本地 history.json 写坏或无限增大。 ---------- */

const HISTORY_TOOL_IDS = new Set([
  'timestamp', 'base64', 'base32', 'file-b64', 'url-codec', 'json', 'jwt', 'radix', 'hash',
  'aes', 'rsa', 'unicode', 'encoding', 'date-calc', 'cron', 'uuid', 'case-convert',
  'text-stat', 'qrcode', 'color', 'unit-convert', 'mock-data', 'ascii', 'file-hash',
])
const MAX_HISTORY_TOOLS = 28 // 工具总数 24，余量 4
const MAX_RECORDS_PER_TOOL = 60 // 前端每工具 50 条，60 为防异常上限
const MAX_TOTAL_RECORDS = 1200
const MAX_INPUT_CHARS = 5200 // 前端截断 5000
const MAX_OUTPUT_CHARS = 500 // 前端摘要 200
const MAX_HISTORY_FILE_CHARS = 8 * 1024 * 1024 // 序列化后全文上限
const HISTORY_RECORD_KEYS = new Set(['input', 'output', 'ts'])

/** 全量校验前端传入的历史结构：任一维度超限即整体拒绝（不做静默裁剪，避免掩盖异常） */
function isValidHistory(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false
  if (data.version !== 1) return false
  // 顶层仅允许 version / history 两个键，附带字段一律拒绝（审查 M-4）
  if (Object.keys(data).some((k) => k !== 'version' && k !== 'history')) return false
  const h = data.history
  if (!h || typeof h !== 'object' || Array.isArray(h)) return false
  const ids = Object.keys(h)
  if (ids.length > MAX_HISTORY_TOOLS) return false
  let total = 0
  for (const id of ids) {
    if (!HISTORY_TOOL_IDS.has(id)) return false
    const list = h[id]
    if (!Array.isArray(list) || list.length > MAX_RECORDS_PER_TOOL) return false
    total += list.length
    if (total > MAX_TOTAL_RECORDS) return false
    for (const r of list) {
      if (!r || typeof r !== 'object' || Array.isArray(r)) return false
      if (!Number.isFinite(r.ts)) return false
      if (typeof r.input !== 'string' || r.input.length > MAX_INPUT_CHARS) return false
      if (typeof r.output !== 'string' || r.output.length > MAX_OUTPUT_CHARS) return false
      for (const k of Object.keys(r)) {
        if (!HISTORY_RECORD_KEYS.has(k)) return false
      }
    }
  }
  return true
}

/* ---------- 文件保存（R1.5 另存为，审核必改项）：保存位置由 preload 自己调用
   utools.showSaveDialog 取得并直接落盘，本接口不接受渲染进程传入的任何路径——
   fileName 仅作为对话框的默认文件名建议（会剥离全部路径成分），
   实际写入路径完全由用户在对话框中的选择决定。 ---------- */

/** 单次写入硬上限：32 MB（前端 >10 MB 仅警告；此上限防渲染层异常输入撑爆内存 / 磁盘） */
const SAVE_MAX_BYTES = 32 * 1024 * 1024
const SAVE_MAX_B64_CHARS = Math.ceil((SAVE_MAX_BYTES * 4) / 3) + 4

/** 对话框默认文件名：仅保留文件名部分并剔除非法字符，防止把对话框初始位置指到任意目录 */
function sanitizeFileName(name) {
  const base = path
    .basename(String(name ?? ''))
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/^\.+/, '') // '..' / '...' 等纯点名称会被当作目录层级，一并剥除
    .trim()
    .slice(0, 200)
  return base || 'converted.bin'
}

/** 校验保存对话框返回的路径：非空、绝对路径、非根 / 盘符、不是已存在的目录 */
function validateDialogPath(filePath) {
  const p = path.normalize(String(filePath))
  if (!p.trim()) throw new Error('保存路径为空')
  if (!path.isAbsolute(p)) throw new Error('保存路径必须是绝对路径')
  const root = path.parse(p).root
  if (path.resolve(p) === path.resolve(root)) throw new Error('保存路径不能是根目录 / 盘符')
  let st = null
  try {
    st = fs.statSync(p)
  } catch (e) {
    /* 不存在 → 新文件，可写 */
  }
  if (st && st.isDirectory()) throw new Error('保存目标是一个目录，请在对话框中选择文件名')
  return p
}

window.services = {
  /** 构建标记：preload 只在插件装载时执行一次，用于诊断「渲染进程新、preload 旧」的版本偏差 */
  __buildTag: 'v1.1.1-20261130',
  /** 支持的流式哈希算法清单（与 src/utils/convert/fileHash.js FORMAT_ALGOS 对齐，去 crc32）——测试三方锁定用 */
  __algos: ALGOS.slice(),
  /**
   * 哈希计算（PRD 4.3.6）
   * @param {string} text
   * @param {'md5'|'sha1'|'sha256'|'sha512'} algo
   * @returns {string} 小写 hex
   */
  hash(text, algo) {
    if (!ALGOS.includes(algo)) throw new Error('不支持的算法: ' + algo)
    return createHash(algo).update(String(text ?? ''), 'utf-8').digest('hex')
  },

  /** 基于私钥导出公钥（等价 openssl rsa -pubout）——委托顶层实现，避免双份逻辑漂移（W4 审查 I-5） */
  rsaExtractPublic(privatePem) {
    return rsaExtractPublic(privatePem)
  },

  /**
   * 生成 RSA 密钥对（2048/4096；4096 耗时秒级，UI 需先显示 loading 再调用）
   * @returns {{ publicKey: string, privateKey: string }} SPKI PEM / PKCS#8 PEM
   */
  rsaGenerateKeyPair(bits) {
    return rsaGenerateKeyPair(bits)
  },

  /** 公钥加密（OAEP-SHA256 默认 / PKCS#1 v1.5 可选）→ Base64 */
  rsaPublicEncrypt(publicPem, dataB64, padding) {
    return rsaWrap(() => rsaPublicEncryptDo(publicPem, dataB64, padding))
  },

  /** 私钥解密（对应加密填充）→ Base64（UTF-8 解码由 UI 负责） */
  rsaPrivateDecrypt(privatePem, cipherB64, padding) {
    return rsaWrap(() => rsaPrivateDecryptDo(privatePem, cipherB64, padding))
  },

  /** 私钥签名（SHA-256 / SHA-1，PKCS#1 v1.5）→ Base64；data 为 UTF-8 文本 */
  rsaSign(privatePem, data, hash) {
    if (!RSA_HASHES.includes(hash)) throw new Error('不支持的哈希算法：' + hash + '（仅支持 SHA-256 / SHA-1）')
    return rsaWrap(() => rsaSignDo(privatePem, data, hash))
  },

  /** 公钥验签 → boolean */
  rsaVerify(publicPem, data, sigB64, hash) {
    if (!RSA_HASHES.includes(hash)) throw new Error('不支持的哈希算法：' + hash + '（仅支持 SHA-256 / SHA-1）')
    return rsaWrap(() => rsaVerifyDo(publicPem, data, sigB64, hash))
  },

  /** 读取全部历史：{ version, history: { toolId: [{ input, output, ts }] } } */
  historyRead() {
    return readHistory()
  },

  /**
   * 全量覆盖写入（前端负责合并与裁剪）。preload 侧按 toolId 白名单、条数与长度上限兜底校验，
   * 任何超限 / 未知结构一律拒绝写入并返回 false（审核建议整改 3）。
   * @returns {boolean} 是否成功写入
   */
  historyWrite(data) {
    if (!isValidHistory(data)) return false
    try {
      // 序列化一次并以该结果落盘：长度检查与实际写入的内容严格一致，
      // 不给 getter / Proxy 两次序列化返回不同结果的绕过空间（审查 I-1）
      const json = JSON.stringify(data)
      if (json.length > MAX_HISTORY_FILE_CHARS) return false
      writeHistory(json)
      return true
    } catch (e) {
      return false
    }
  },

  /** 历史文件位置（仅用于界面展示「数据存于本机」，不含敏感内容） */
  historyPath() {
    return historyFile()
  },

  /**
   * 保存文件（R1.5 另存为，审核必改项）：保存位置由 preload 调用宿主保存对话框取得并直接落盘，
   * 接口不接收路径参数。若渲染层仍按旧签名传入字符串路径，直接拒绝。
   * @param {{ base64: string, fileName?: string, title?: string }} opts
   *   base64 文件内容（不含 Data URL 前缀）；fileName 仅作为对话框默认文件名（剥离路径成分）；
   *   title 对话框标题。
   * @returns {boolean} true 已写入；false 用户在对话框中取消
   * @throws 任何校验失败（超限 / 非法路径 / 目录 / 根路径）
   */
  saveFile(opts) {
    if (typeof opts === 'string') {
      // 旧签名 saveFile(filePath, base64) 已废除：渲染进程不得指定写入路径（审核必改项）
      throw new Error('保存接口不接受路径参数：保存位置一律由宿主保存对话框选择')
    }
    const o = opts && typeof opts === 'object' ? opts : {}
    if (typeof utools.showSaveDialog !== 'function') throw new Error('当前 uTools 版本不支持保存对话框')
    const base64 = o.base64
    if (typeof base64 !== 'string') throw new Error('缺少文件内容（base64）')
    if (base64.length > SAVE_MAX_B64_CHARS) {
      throw new Error(`内容超出单次保存上限（${SAVE_MAX_BYTES / (1024 * 1024)} MB），请拆分后再保存`)
    }
    const content = Buffer.from(base64, 'base64')
    if (content.length > SAVE_MAX_BYTES) {
      throw new Error(`内容超出单次保存上限（${SAVE_MAX_BYTES / (1024 * 1024)} MB），请拆分后再保存`)
    }
    // 保存位置：由本层弹出对话框取得（用户取消 → 返回 false，静默）
    const chosen = utools.showSaveDialog({
      title: typeof o.title === 'string' && o.title.trim() ? o.title.trim() : '另存为文件',
      defaultPath: sanitizeFileName(o.fileName),
    })
    if (typeof chosen !== 'string' || !chosen.trim()) return false
    const filePath = validateDialogPath(chosen)
    fs.writeFileSync(filePath, content)
    return true
  },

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
    // 终态（done/error）任务保留在 HASH_JOBS 中：hashProgress 需轮询取回摘要 / 错误信息，
    // 取消路径才由 cancelHash 负责删除；流结束后置空引用避免滞留 fs 流对象
    stream.on('end', () => {
      job.status = 'done'
      job.pct = 100
      job.stream = null
      for (const a of algos) job.algos[a] = hashes[a].digest('hex')
      if (wantCrc) job.algos.crc32 = ((crcReg ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0')
    })
    stream.on('error', (e) => {
      const canceled = !HASH_JOBS.has(jobId)
      job.status = canceled ? 'canceled' : 'error'
      job.error = canceled ? '已取消' : `文件读取失败：${e.message}`
      job.stream = null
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
   * @returns {boolean} true = 已取消；false = 任务不存在或已结束（done/error 不可再取消）
   */
  cancelHash(jobId) {
    const job = HASH_JOBS.get(String(jobId))
    if (!job || job.status !== 'running') return false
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
