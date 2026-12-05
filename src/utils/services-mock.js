/**
 * preload services 浏览器 mock（utils/utools.js 在非 uTools 环境启用）
 * 接口与 public/preload.js 一致：hash / historyRead / historyWrite
 * · SHA 系列：Web Crypto（Node ≥20 的 vitest 环境同样可用，正确性有单测保证）
 * · MD5：纯 JS 实现（src/utils/md5.js）
 * · 历史：localStorage 持久化（不可用则内存）
 */
import { md5Hex } from './md5.js'
// 文件哈希 mock（R2.4，浏览器调试）：filePath 不可用，页面传 { name, bytes, algos, crc32 }
// bytes 为 ArrayBuffer/Uint8Array；SHA 走 WebCrypto、MD5 走 md5.js、CRC32 走 convert/fileHash.js 纯函数
import { crc32Finish, crc32Init, crc32Update } from './convert/fileHash.js'

/* 与 preload 的 RSA_HASHES 对齐：RSA 签名/验签仅支持 SHA-256 / SHA-1，未知哈希显式抛错（W4 审查 M-6） */
const RSA_HASH_NAMES = { sha1: 'SHA-1', sha256: 'SHA-256' }
/* 哈希工具 mock 用：digest 支持 SHA 全系 */
const SHA_NAMES = { sha1: 'SHA-1', sha256: 'SHA-256', sha512: 'SHA-512' }

/* ---------- RSA mock（WebCrypto）：与 preload 行为对齐（OAEP-SHA256 / PKCS#1 v1.5 / RSASSA-PKCS1-v1_5） ---------- */

const RSA_BITS = [2048, 4096]

function pemEncode(label, der) {
  const b64 = btoa(String.fromCharCode(...new Uint8Array(der)))
  const lines = b64.match(/.{1,64}/g) || []
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`
}

/** 剥离 PEM 头尾与空白（容忍 PKCS#1 旧形态 BEGIN RSA PRIVATE KEY，与 preload 行为对齐，W4 审查 M-2） */
function pemDecode(pem) {
  const body = String(pem ?? '')
    .replace(/-----(?:BEGIN|END) (?:RSA )?(?:PUBLIC|PRIVATE) KEY-----/g, '')
    .replace(/\s+/g, '')
  if (!/^[A-Za-z0-9+/=]+$/.test(body) || body.length < 100) throw new Error('PEM 格式不正确')
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
}

function rsaAlg(padding) {
  return padding === 'pkcs1' ? 'RSAES-PKCS1-v1_5' : 'RSA-OAEP'
}

/** 与 preload 的 rsaWrap 对齐：统一友好错误；PKCS#1 v1.5 需要内核支持（Node 的 WebCrypto 不含该算法） */
function rsaWrapAsync(promise, padding) {
  return promise.catch((e) => {
    if (padding === 'pkcs1' && (e?.name === 'NotSupportedError' || /Unrecognized algorithm/i.test(e?.message || ''))) {
      throw new Error('当前浏览器内核不支持 PKCS#1 v1.5（WebCrypto），请在 uTools 中使用')
    }
    throw new Error('RSA 操作失败：密钥格式不正确，或密文 / 填充方式与密钥不匹配')
  })
}

const memory = (() => {
  try {
    localStorage.setItem('__probe__', '1')
    localStorage.removeItem('__probe__')
    return localStorage
  } catch (e) {
    const m = new Map()
    return {
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: (k) => m.delete(k),
    }
  }
})()

const HS_KEY = 'devtools-kit:history'

/* ---------- 文件哈希 mock（R2.4）：与 preload hashFile/hashProgress/cancelHash/pickFiles 同契约 ---------- */

/* 与 preload 的 ALGOS 对齐：node:crypto 系算法白名单（md5 在 mock 侧单独走 md5.js） */
const FILE_ALGOS = ['md5', 'sha1', 'sha256', 'sha512']

/** 后台哈希任务表：jobId → { status, name, bytes, algos, crc32, size, result }（浏览器侧内存字节） */
const FILE_HASH_JOBS = new Map()

/** ArrayBuffer/Uint8Array → 小写 hex */
function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * md5Hex 只接受字符串（内部经 TextEncoder 按 UTF-8 重编码），字节入参需适配：
 * 优先按 UTF-8 严格解码（合法文本文件——含中文——解码/重编码字节精确往返，MD5 与真机一致；
 * ignoreBOM 防 BOM 被剥除导致偏差）；非法 UTF-8（真二进制）退回逐字节 Latin-1 串，
 * 该路径仅对纯 ASCII 字节精确（mock 无 2GB 大文件场景，可接受；二进制校验以真机 preload 为准）。
 */
function md5ArgOfBytes(u8) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(u8)
  } catch (e) {
    return Array.from(u8, (b) => String.fromCharCode(b)).join('')
  }
}

function readHistory() {
  try {
    const data = JSON.parse(memory.getItem(HS_KEY))
    if (data && typeof data === 'object' && data.version === 1 && data.history) return data
  } catch (e) {
    /* 首次/损坏 */
  }
  return { version: 1, history: {} }
}

export default {
  __mock: true,
  __buildTag: 'mock-browser',

  async hash(text, algo) {
    const t = String(text ?? '')
    if (algo === 'md5') return md5Hex(t)
    const name = SHA_NAMES[algo]
    if (!name) throw new Error('不支持的算法: ' + algo)
    const buf = await crypto.subtle.digest(name, new TextEncoder().encode(t))
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
  },

  historyRead() {
    return readHistory()
  },

  historyWrite(data) {
    if (!data || typeof data !== 'object' || data.version !== 1) return false
    memory.setItem(HS_KEY, JSON.stringify(data))
    return true
  },

  /** 历史文件位置（界面展示用）；浏览器调试模式历史保存在 localStorage，无文件路径 */
  historyPath() {
    return ''
  },

  /** 另存为在浏览器调试模式不可用（UI 按环境隐藏入口），此处仅兜底。
      真实实现在 preload：保存位置由 preload 弹出宿主对话框取得，接口不接收路径参数（审核必改项） */
  saveFile() {
    throw new Error('浏览器调试模式不支持保存文件')
  },

  /* ---- 文件哈希 mock（R2.4，浏览器调试）：与 preload 同名同契约的三段式（启动/轮询/取消） ---- */

  /**
   * 启动文件哈希：浏览器无文件路径，页面传文件字节（input[type=file] / 拖拽读出的 ArrayBuffer）。
   * 同步登记任务并返回 jobId；计算延迟到首次 hashProgress 调用时一次性完成。
   * @param {{ name?: string, bytes: ArrayBuffer|Uint8Array, algos?: string[], crc32?: boolean }} opts
   * @returns {{ jobId: string, size: number }}
   * @throws 算法全空 / bytes 缺失或类型非法
   */
  hashFile(opts) {
    const o = opts && typeof opts === 'object' ? opts : {}
    const algos = Array.isArray(o.algos) ? o.algos.filter((a) => FILE_ALGOS.includes(a)) : []
    const wantCrc = o.crc32 === true
    if (!algos.length && !wantCrc) throw new Error('至少勾选一种算法')
    let u8
    if (o.bytes instanceof Uint8Array) u8 = o.bytes
    else if (o.bytes instanceof ArrayBuffer) u8 = new Uint8Array(o.bytes)
    else throw new Error('浏览器调试模式不支持 filePath：请传文件字节（bytes: ArrayBuffer / Uint8Array）')
    const jobId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    FILE_HASH_JOBS.set(jobId, {
      status: 'running',
      name: typeof o.name === 'string' ? o.name : '',
      bytes: u8,
      algos,
      crc32: wantCrc,
      size: u8.length,
      result: null,
    })
    return { jobId, size: u8.length }
  },

  /**
   * 轮询哈希任务：首次调用完成全部计算（SHA → WebCrypto、MD5 → md5.js、CRC32 → 纯函数按 1 MiB 分块），
   * 置 done 并缓存结果；已 done 的 jobId 幂等直接返回；无此 jobId 返回 missing（pct 100）。
   */
  async hashProgress(jobId) {
    const job = FILE_HASH_JOBS.get(String(jobId))
    if (!job) return { status: 'missing', processed: 0, total: 0, pct: 100, error: '', algos: {} }
    if (!job.result) {
      const u8 = job.bytes
      const out = {}
      for (const a of job.algos) {
        if (a === 'md5') out.md5 = md5Hex(md5ArgOfBytes(u8))
        else out[a] = toHex(await crypto.subtle.digest(SHA_NAMES[a], u8))
      }
      if (job.crc32) {
        let reg = crc32Init()
        for (let off = 0; off < job.size; off += 1024 * 1024) {
          reg = crc32Update(reg, u8.subarray(off, Math.min(off + 1024 * 1024, job.size)))
        }
        out.crc32 = crc32Finish(reg)
      }
      job.status = 'done'
      job.result = { algos: out, size: job.size }
      job.bytes = null // 计算完成即释放字节引用，done 任务仅保留摘要结果（幂等返回）
    }
    return { status: 'done', processed: job.size, total: job.size, pct: 100, error: '', algos: { ...job.result.algos } }
  },

  /** 取消任务：仅运行中可取消（删除即后续轮询 missing）；返回 boolean 与 preload 对齐 */
  cancelHash(jobId) {
    const job = FILE_HASH_JOBS.get(String(jobId))
    if (!job || job.status !== 'running') return false
    FILE_HASH_JOBS.delete(String(jobId))
    return true
  },

  /** 多选文件对话框在浏览器无宿主实现：返回空数组，页面走 input[type=file]（与 uTools 环境双形态对齐） */
  pickFiles() {
    return []
  },

  /* ---- RSA mock（WebCrypto）：行为与 preload 对齐 ---- */

  async rsaGenerateKeyPair(bits) {
    const modulusLength = RSA_BITS.includes(Number(bits)) ? Number(bits) : 2048
    const kp = await crypto.subtle.generateKey(
      { name: 'RSA-OAEP', modulusLength, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['encrypt', 'decrypt'],
    )
    return {
      publicKey: pemEncode('PUBLIC KEY', await crypto.subtle.exportKey('spki', kp.publicKey)),
      privateKey: pemEncode('PRIVATE KEY', await crypto.subtle.exportKey('pkcs8', kp.privateKey)),
    }
  },

  /** WebCrypto 无法从 PKCS#8 直接派生 SPKI，浏览器调试模式不提供该操作 */
  async rsaExtractPublic() {
    throw new Error('浏览器调试模式不支持「私钥提取公钥」，请在 uTools 中使用')
  },

  async rsaPublicEncrypt(publicPem, dataB64, padding) {
    const alg = rsaAlg(padding)
    return rsaWrapAsync(
      (async () => {
        const key = await crypto.subtle.importKey(
          'spki',
          pemDecode(publicPem),
          alg === 'RSA-OAEP' ? { name: alg, hash: 'SHA-256' } : { name: alg },
          false,
          ['encrypt'],
        )
        const plain = Uint8Array.from(atob(String(dataB64 || '')), (c) => c.charCodeAt(0))
        const cipher = await crypto.subtle.encrypt({ name: alg }, key, plain)
        return btoa(String.fromCharCode(...new Uint8Array(cipher)))
      })(),
      padding,
    )
  },

  async rsaPrivateDecrypt(privatePem, cipherB64, padding) {
    const alg = rsaAlg(padding)
    return rsaWrapAsync(
      (async () => {
        const key = await crypto.subtle.importKey(
          'pkcs8',
          pemDecode(privatePem),
          alg === 'RSA-OAEP' ? { name: alg, hash: 'SHA-256' } : { name: alg },
          false,
          ['decrypt'],
        )
        const cipher = Uint8Array.from(atob(String(cipherB64 || '')), (c) => c.charCodeAt(0))
        const plain = await crypto.subtle.decrypt({ name: alg }, key, cipher)
        return btoa(String.fromCharCode(...new Uint8Array(plain)))
      })(),
      padding,
    )
  },

  async rsaSign(privatePem, data, hash) {
    const name = RSA_HASH_NAMES[hash]
    if (!name) throw new Error('不支持的哈希算法：' + hash + '（仅支持 SHA-256 / SHA-1）')
    return rsaWrapAsync(
      (async () => {
        const key = await crypto.subtle.importKey(
          'pkcs8',
          pemDecode(privatePem),
          { name: 'RSASSA-PKCS1-v1_5', hash: name },
          false,
          ['sign'],
        )
        const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(String(data ?? '')))
        return btoa(String.fromCharCode(...new Uint8Array(sig)))
      })(),
    )
  },

  async rsaVerify(publicPem, data, sigB64, hash) {
    const name = RSA_HASH_NAMES[hash]
    if (!name) throw new Error('不支持的哈希算法：' + hash + '（仅支持 SHA-256 / SHA-1）')
    return rsaWrapAsync(
      (async () => {
        const key = await crypto.subtle.importKey(
          'spki',
          pemDecode(publicPem),
          { name: 'RSASSA-PKCS1-v1_5', hash: name },
          false,
          ['verify'],
        )
        const sig = Uint8Array.from(atob(String(sigB64 || '')), (c) => c.charCodeAt(0))
        return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, new TextEncoder().encode(String(data ?? '')))
      })(),
    )
  },
}
