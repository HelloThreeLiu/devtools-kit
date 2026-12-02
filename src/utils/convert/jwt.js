/**
 * JWT 解码（R1.8，v1.2.0）——首版仅解码不验签（验签需用户密钥，HMAC 验签列入后续评估）
 * · 三段式 header.payload.signature 与两段式（缺 signature）容错；第三段为空同缺签名；
 * · 容忍「Bearer 」前缀与段内空白 / 换行（decodeB64 已剥离全部空白与零宽字符）；
 * · header / payload 为 Base64URL 编码的 JSON：复用 base64.js 解码（URL-Safe 归一 +
 *   自动补位 + fatal UTF-8 校验），再 JSON.parse 并要求为对象；
 * · 时间声明 exp / iat / nbf（NumericDate，秒）转本地时间并标注状态；now 可注入（测试用）。
 * 零依赖纯函数；错误消息一律带段位与原因。
 */
import { decodeB64 } from './base64.js'

const TIME_CLAIMS = { exp: '过期时间', iat: '签发时间', nbf: '生效时间' }

/** 解码单段：Base64URL → UTF-8 文本 → JSON 对象；失败返回带段位的错误 */
function decodeSegment(seg, name) {
  const r = decodeB64(seg)
  if (!r.ok) return { ok: false, error: `${name} 段不是合法的 Base64URL：${r.error}` }
  let obj
  try {
    obj = JSON.parse(r.data)
  } catch (e) {
    return { ok: false, error: `${name} 段解码成功但不是合法的 JSON：${e.message}` }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, error: `${name} 段应为 JSON 对象，实际为 ${Array.isArray(obj) ? '数组' : typeof obj}` }
  }
  return { ok: true, obj, text: JSON.stringify(obj, null, 2) }
}

/** NumericDate（秒）→ 本地时间 YYYY-MM-DD HH:mm:ss */
export function formatLocalTime(ms) {
  const d = new Date(ms)
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/**
 * 时间声明行：exp → 已过期/有效；nbf → 未生效/有效；iat → 仅展示（晚于当前给提示）。
 * 非有限数值的声明跳过。
 * @returns {Array<{ key:string, name:string, value:string, time:string, status:string }>}
 */
export function timeClaimRows(payload, now = Date.now()) {
  const rows = []
  for (const [key, name] of Object.entries(TIME_CLAIMS)) {
    const v = payload?.[key]
    if (typeof v !== 'number' || !Number.isFinite(v)) continue
    const ms = v * 1000
    let status = ''
    if (key === 'exp') status = ms < now ? '已过期' : '有效'
    else if (key === 'nbf') status = ms > now ? '未生效' : '有效'
    else if (key === 'iat') status = ms > now ? '晚于当前时间' : ''
    rows.push({ key, name, value: String(v), time: formatLocalTime(ms), status })
  }
  return rows
}

/**
 * 声明表格：payload 全部顶层声明成行；时间声明附本地时间与状态。
 * 值序列化：字符串原样，其余压缩 JSON（对象 / 数组 / null / 布尔 / 数值）。
 * @returns {Array<{ key:string, name:string, value:string, time:string, status:string }>}
 */
export function claimRows(payload, now = Date.now()) {
  const times = new Map(timeClaimRows(payload, now).map((r) => [r.key, r]))
  return Object.keys(payload ?? {}).map((k) => {
    const v = payload[k]
    const t = times.get(k)
    return {
      key: k,
      name: t ? t.name : '',
      value: typeof v === 'string' ? v : JSON.stringify(v),
      time: t ? t.time : '',
      status: t ? t.status : '',
    }
  })
}

/**
 * JWT 解码主入口
 * @param {string} str token（容忍 Bearer 前缀 / 首尾与段内空白）
 * @param {number} [now] 当前时间戳（毫秒，测试注入用）
 * @returns {{ ok:false, empty:true } | { ok:false, error:string } | {
 *   ok:true, header:{ obj:Object, text:string }, payload:{ obj:Object, text:string },
 *   signature:string, signatureMissing:boolean, claims:Array
 * }}
 */
export function decodeJwt(str, now = Date.now()) {
  const raw = String(str ?? '').trim()
  if (!raw) return { ok: false, empty: true }
  const token = raw.replace(/^Bearer\s+/i, '')
  const parts = token.split('.')
  if (parts.length === 1) {
    return { ok: false, error: '段数不合法：JWT 由 . 分隔的 header.payload.signature（2–3 段）组成，当前只有 1 段——请确认粘贴的是完整 token' }
  }
  if (parts.length > 3) {
    return { ok: false, error: `段数不合法：JWT 由 . 分隔的 header.payload.signature（2–3 段）组成，当前 ${parts.length} 段` }
  }
  if (!parts[0] || !parts[1]) {
    return { ok: false, error: 'header / payload 段为空：JWT 三段中前两段不能为空段' }
  }

  const h = decodeSegment(parts[0], 'header')
  if (!h.ok) return h
  const p = decodeSegment(parts[1], 'payload')
  if (!p.ok) return p

  return {
    ok: true,
    header: { obj: h.obj, text: h.text },
    payload: { obj: p.obj, text: p.text },
    signature: parts[2] || '',
    signatureMissing: !parts[2],
    claims: claimRows(p.obj, now),
  }
}
