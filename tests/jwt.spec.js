import { describe, expect, test } from 'vitest'
import { claimRows, decodeJwt, formatLocalTime, timeClaimRows } from '../src/utils/convert/jwt.js'
import { encodeB64 } from '../src/utils/convert/base64.js'

/** 用本仓库已验证的 encodeB64 构造 JWT（URL-Safe 无填充，与真实 token 编码一致） */
function makeJwt(header, payload, signature = 'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c') {
  const h = encodeB64(JSON.stringify(header), { urlSafe: true }).data
  const p = encodeB64(JSON.stringify(payload), { urlSafe: true }).data
  return signature === null ? `${h}.${p}` : `${h}.${p}.${signature}`
}

/* jwt.io 官方示例 token（HS256），作为第三方真实向量对拍 */
const JWT_IO =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'

describe('decodeJwt：真实向量与段式容错', () => {
  test('jwt.io 标准 token 完整解码（验收：竞品失败案例）', () => {
    const r = decodeJwt(JWT_IO)
    expect(r.ok).toBe(true)
    expect(r.header.obj).toEqual({ alg: 'HS256', typ: 'JWT' })
    expect(r.payload.obj).toEqual({ sub: '1234567890', name: 'John Doe', iat: 1516239022 })
    expect(r.signature).toBe('SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c')
    expect(r.signatureMissing).toBe(false)
    expect(r.header.text).toBe(JSON.stringify({ alg: 'HS256', typ: 'JWT' }, null, 2))
    expect(r.payload.text).toBe(JSON.stringify({ sub: '1234567890', name: 'John Doe', iat: 1516239022 }, null, 2))
  })

  test('构造 token 往返（encodeB64 urlSafe ↔ decodeJwt）', () => {
    const r = decodeJwt(makeJwt({ alg: 'HS512' }, { sub: 'demo', exp: 4102444800 }))
    expect(r.ok).toBe(true)
    expect(r.header.obj.alg).toBe('HS512')
    expect(r.payload.obj.exp).toBe(4102444800)
  })

  test('两段式（无 signature）容错：signatureMissing = true', () => {
    const r = decodeJwt(makeJwt({ alg: 'none' }, { sub: 'a' }, null))
    expect(r.ok).toBe(true)
    expect(r.signatureMissing).toBe(true)
    expect(r.signature).toBe('')
  })

  test('第三段为空（a.b. 形态）按缺签名处理', () => {
    const r = decodeJwt('eyJhIjoxfQ.eyJiIjoyfQ.')
    expect(r.ok).toBe(true)
    expect(r.signatureMissing).toBe(true)
  })

  test('Bearer 前缀容错', () => {
    const r = decodeJwt('Bearer ' + JWT_IO)
    expect(r.ok).toBe(true)
    expect(r.payload.obj.sub).toBe('1234567890')
  })

  test('段内换行 / 空白（文档折叠排版）容错', () => {
    const broken = JWT_IO.slice(0, 30) + '\n  ' + JWT_IO.slice(30)
    const r = decodeJwt(broken)
    expect(r.ok).toBe(true)
    expect(r.payload.obj.name).toBe('John Doe')
  })

  test('空输入返回 empty', () => {
    expect(decodeJwt('')).toEqual({ ok: false, empty: true })
    expect(decodeJwt('   ')).toEqual({ ok: false, empty: true })
  })
})

describe('decodeJwt：报错含段位与原因（验收）', () => {
  test('单段：提示确认完整 token', () => {
    const r = decodeJwt('eyJhbGciOiJIUzI1NiJ9')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('段数不合法')
    expect(r.error).toContain('1 段')
  })

  test('四段：段数不合法', () => {
    const r = decodeJwt('a.b.c.d')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('4 段')
  })

  test('header / payload 空段', () => {
    expect(decodeJwt('.abc').error).toContain('空')
    expect(decodeJwt('eyJhIjoxfQ..sig').error).toContain('空')
  })

  test('非法 Base64URL 指明段位', () => {
    const r = decodeJwt('###{].eyJhIjoyfQ.sig')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('header 段')
    expect(r.error).toContain('Base64URL')
    const r2 = decodeJwt(makeJwt({ alg: 'HS256' }, { a: 1 }).replace(/^(.*?)\./, '!!!!.$1'))
    expect(r2.ok).toBe(false)
  })

  test('解码成功但非 JSON 指明段位', () => {
    const notJson = encodeB64('not json', { urlSafe: true }).data
    const r = decodeJwt(`eyJhIjoxfQ.${notJson}.sig`)
    expect(r.ok).toBe(false)
    expect(r.error).toContain('payload 段')
    expect(r.error).toContain('JSON')
  })

  test('段为 JSON 数组（非对象）报错', () => {
    const arr = encodeB64('[1,2]', { urlSafe: true }).data
    const r = decodeJwt(`${arr}.eyJhIjoyfQ.sig`)
    expect(r.ok).toBe(false)
    expect(r.error).toContain('header 段')
    expect(r.error).toContain('对象')
  })
})

describe('时间声明（exp / iat / nbf，now 可注入）', () => {
  const NOW = Date.UTC(2026, 0, 1, 12, 0, 0) // 2026-01-01 12:00:00 UTC（本地断言用 Date 自身换算）

  test('exp 过去 → 已过期；exp 未来 → 有效', () => {
    const rows = timeClaimRows({ exp: NOW / 1000 - 3600, exp2: 0 }, NOW)
    expect(rows.find((x) => x.key === 'exp').status).toBe('已过期')
    const rows2 = timeClaimRows({ exp: NOW / 1000 + 3600 }, NOW)
    expect(rows2[0].status).toBe('有效')
  })

  test('nbf 未来 → 未生效；nbf 过去 → 有效', () => {
    expect(timeClaimRows({ nbf: NOW / 1000 + 60 }, NOW)[0].status).toBe('未生效')
    expect(timeClaimRows({ nbf: NOW / 1000 - 60 }, NOW)[0].status).toBe('有效')
  })

  test('iat 过去仅展示时间（无状态）；iat 晚于当前给提示', () => {
    const past = timeClaimRows({ iat: NOW / 1000 - 60 }, NOW)[0]
    expect(past.status).toBe('')
    expect(past.time).toBeTruthy()
    const future = timeClaimRows({ iat: NOW / 1000 + 60 }, NOW)[0]
    expect(future.status).toBe('晚于当前时间')
  })

  test('非数值 / 缺失的时间声明跳过', () => {
    expect(timeClaimRows({ exp: 'soon', iat: null }, NOW)).toEqual([])
    expect(timeClaimRows({}, NOW)).toEqual([])
  })

  test('默认 now = Date.now()（真实调用不注入）', () => {
    const r = decodeJwt(makeJwt({ alg: 'HS256' }, { exp: Math.floor(Date.now() / 1000) - 10 }))
    expect(r.claims.find((c) => c.key === 'exp').status).toBe('已过期')
  })

  test('decodeJwt.claims：全部顶层声明成行，时间声明附本地时间与状态（验收：声明表格）', () => {
    const r = decodeJwt(makeJwt({ alg: 'HS256' }, { sub: 'demo', roles: ['a', 'b'], exp: 4102444800, jti: 7 }), NOW)
    const keys = r.claims.map((c) => c.key)
    expect(keys).toEqual(['sub', 'roles', 'exp', 'jti'])
    const roles = r.claims.find((c) => c.key === 'roles')
    expect(roles.value).toBe(JSON.stringify(['a', 'b']))
    expect(roles.time).toBe('')
    const exp = r.claims.find((c) => c.key === 'exp')
    expect(exp.status).toBe('有效')
    expect(exp.time).toBe(formatLocalTime(4102444800 * 1000))
  })
})

describe('claimRows 值序列化', () => {
  test('字符串原样 / 数值转串 / 对象压缩 JSON / null → "null"', () => {
    const rows = claimRows({ s: 'txt', n: 42, o: { k: 1 }, z: null, b: true })
    const by = Object.fromEntries(rows.map((r) => [r.key, r.value]))
    expect(by.s).toBe('txt')
    expect(by.n).toBe('42')
    expect(by.o).toBe('{"k":1}')
    expect(by.z).toBe('null')
    expect(by.b).toBe('true')
  })
})

describe('formatLocalTime（本地时区 YYYY-MM-DD HH:mm:ss）', () => {
  test('与本地 Date 字段逐项一致（跨时区稳定）', () => {
    const ms = Date.UTC(2026, 5, 15, 8, 30, 45)
    const d = new Date(ms)
    const p = (x) => String(x).padStart(2, '0')
    const expected = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
    expect(formatLocalTime(ms)).toBe(expected)
    expect(formatLocalTime(ms)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  })

  test('Epoch 0 不抛错', () => {
    expect(formatLocalTime(0)).toMatch(/^1970-01-01 \d{2}:\d{2}:\d{2}$/)
  })
})
