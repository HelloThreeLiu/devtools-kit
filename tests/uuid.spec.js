import { describe, expect, test } from 'vitest'
import {
  formatUuid,
  generateBatch,
  generateUuids,
  monotonicUlid,
  ulid,
  ULID_RE,
  uuidV4,
  uuidV7,
  UUID_V4_RE,
  UUID_V7_RE,
} from '../src/utils/convert/uuid.js'

/** 可复现的确定性随机源（测试用） */
function seqRandom(seed = 0x2f6e2b1) {
  let s = seed
  return (len) => {
    const out = new Uint8Array(len)
    for (let i = 0; i < len; i++) {
      s = (s * 1664525 + 1013904223) >>> 0
      out[i] = s & 0xff
    }
    return out
  }
}

describe('UUID v4（PRD 4.5.1）', () => {
  test('格式符合 RFC 4122：版本位 4、变体位 8/9/a/b', () => {
    for (let i = 0; i < 200; i++) {
      expect(uuidV4()).toMatch(UUID_V4_RE)
    }
  })

  test('批量 100 个无重复且全部合法', () => {
    const list = generateUuids(100)
    expect(list.length).toBe(100)
    expect(new Set(list).size).toBe(100)
    list.forEach((u) => expect(u).toMatch(UUID_V4_RE))
  })

  test('数量越界收敛到 1–100', () => {
    expect(generateUuids(0).length).toBe(1)
    expect(generateUuids(-5).length).toBe(1)
    expect(generateUuids(1000).length).toBe(100)
    expect(generateUuids('abc').length).toBe(1)
  })

  test('格式变换：无连字符 / 大写', () => {
    const u = '550e8400-e29b-41d4-a716-446655440000'
    expect(formatUuid(u, 'none')).toBe('550e8400e29b41d4a716446655440000')
    expect(formatUuid(u, 'upper')).toBe('550E8400-E29B-41D4-A716-446655440000') // 大写保留连字符
    expect(formatUuid(u, 'standard')).toBe(u)
  })

  test('生成结果应用格式', () => {
    const [u] = generateUuids(1, 'upper', seqRandom())
    expect(u).toBe(u.toUpperCase()) // 大写
    const [v] = generateUuids(1, 'none', seqRandom())
    expect(v).not.toContain('-') // 无连字符
  })

  test('确定性随机源下输出可复现', () => {
    const a = uuidV4(seqRandom(1))
    const b = uuidV4(seqRandom(1))
    expect(a).toBe(b)
  })
})

/* ---------- R2.1：UUID v7（RFC 9562）与 ULID ---------- */

const ULID_ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
/** 独立复算 ULID 时间字段（不调用被测函数） */
const ulidTimeOf = (s) =>
  Number([...s.slice(0, 10)].reduce((acc, ch) => acc * 32n + BigInt(ULID_ALPHA.indexOf(ch)), 0n))

describe('UUID v7（RFC 9562，R2.1）', () => {
  test('格式、版本位 7、变体位 10x（真实熵源 200 次）', () => {
    for (let i = 0; i < 200; i++) expect(uuidV7()).toMatch(UUID_V7_RE)
  })

  test('时间戳字段与注入时刻精确一致', () => {
    const now = 1780000000000
    const u = uuidV7(now)
    const hex = u.replace(/-/g, '').slice(0, 12)
    expect(parseInt(hex, 16)).toBe(now)
  })

  test('真实时间 ±1ms 内（验收：与生成时刻一致）', () => {
    const u = uuidV7()
    const ts = parseInt(u.replace(/-/g, '').slice(0, 12), 16)
    expect(Math.abs(ts - Date.now())).toBeLessThanOrEqual(1)
  })

  test('确定性：固定 now + 固定随机源（独立复算字节布局）', () => {
    const NOW = 1780000000000
    const fixed = () => Uint8Array.from({ length: 16 }, () => 0xab)
    // 期望：0..5 字节 = ts 大端；b[6] = 0xab&0x0f|0x70 = 0x7b；b[8] = 0xab&0x3f|0x80 = 0xab；其余 0xab
    const tsHex = NOW.toString(16).padStart(12, '0')
    const body = tsHex + '7babab' + 'ab'.repeat(7)
    const expected = `${body.slice(0, 8)}-${body.slice(8, 12)}-${body.slice(12, 16)}-${body.slice(16, 20)}-${body.slice(20)}`
    expect(uuidV7(NOW, fixed)).toBe(expected)
  })

  test('时间越界收敛：负数 → 0；超 48bit 上限 → 截断', () => {
    expect(uuidV7(-5, () => new Uint8Array(16)).startsWith('00000000-0000-')).toBe(true)
    expect(uuidV7(281474976710655, () => new Uint8Array(16)).startsWith('ffffffff-ffff-')).toBe(true)
    expect(uuidV7(999999999999999, () => new Uint8Array(16)).startsWith('ffffffff-ffff-')).toBe(true)
  })

  test('批量 100 个唯一（真实熵源）', () => {
    const list = generateBatch(100, 'v7')
    expect(new Set(list).size).toBe(100)
    list.forEach((u) => expect(u).toMatch(UUID_V7_RE))
  })

  test('时间字段批内非递减（单调时钟语义）', () => {
    let t = 1780000000000
    const list = generateBatch(50, 'v7', 'standard', { now: () => t, random: seqRandom() })
    const tsOf = (u) => parseInt(u.replace(/-/g, '').slice(0, 12), 16)
    const arr = list.map(tsOf)
    expect([...arr].sort((a, b) => a - b)).toEqual(arr)
  })
})

describe('ULID（R2.1）', () => {
  test('长度 26、Crockford Base32 字母表（无 I L O U）', () => {
    for (let i = 0; i < 200; i++) expect(ulid()).toMatch(ULID_RE)
  })

  test('时间字段解码 = 注入时刻（BigInt 独立复算）；固定零随机源 → 随机段全 0', () => {
    const s = ulid(1700000000000, () => new Uint8Array(16))
    expect(ulidTimeOf(s)).toBe(1700000000000)
    expect(s.slice(10)).toBe('0000000000000000')
  })

  test('时间越界收敛：负数 → 0；上限 2^48-1 → 7ZZZZZZZZZ', () => {
    expect(ulid(-5, () => new Uint8Array(16)).startsWith('0000000000')).toBe(true)
    expect(ulid(281474976710655, () => new Uint8Array(16)).startsWith('7ZZZZZZZZZ')).toBe(true)
  })

  test('确定性：固定 now + 固定随机源输出可复现', () => {
    const source = () => new Uint8Array(16) // 每次全新全零
    const a = ulid(1000, source)
    const b = ulid(1000, source)
    expect(a).toBe(b)
    // 1000 的 Base32 大端编码为 00000000Z8（末位 8、次末位 Z），随机段全 0
    expect(a).toBe('00000000Z8' + '0000000000000000')
  })

  test('真实熵源 100 个唯一且字典序 = 时间序（新毫秒自然递增）', () => {
    let t = 1780000000000
    const now = () => t
    const next = monotonicUlid(undefined, now)
    const list = Array.from({ length: 100 }, () => {
      if (Math.random() < 0.3) t += 1 // 模拟毫秒推进
      return next()
    })
    expect(new Set(list).size).toBe(100)
    expect([...list].sort()).toEqual(list)
  })

  test('Monotonic：同毫秒严格递增且时间字段不变（全零随机源：+1 / +2 不溢出）', () => {
    const now = () => 1000
    const next = monotonicUlid(() => new Uint8Array(10).fill(0x00), now)
    const a = next() // rand = 0
    const b = next() // rand = 1
    const c = next() // rand = 2
    expect(a < b).toBe(true)
    expect(b < c).toBe(true)
    expect(a.slice(0, 10)).toBe(b.slice(0, 10))
    expect(b.slice(0, 10)).toBe(c.slice(0, 10))
    expect(ulidTimeOf(c)).toBe(1000)
    expect(a.slice(10)).toBe('0000000000000000')
    expect(b.slice(10)).toBe('0000000000000001')
  })

  test('Monotonic：随机位溢出 → 时间 +1 后归零继续递增', () => {
    const now = () => 1000
    const next = monotonicUlid(() => Uint8Array.from({ length: 10 }, () => 0xff), now)
    const a = next() // time=1000，随机位 = 2^80-1（全 Z）
    const b = next() // 溢出 → time=1001，随机位归零
    expect(a.slice(10)).toBe('ZZZZZZZZZZZZZZZZ')
    expect(ulidTimeOf(b)).toBe(1001)
    expect(b.slice(0, 10)).not.toBe(a.slice(0, 10))
    const c = next() // time 维持 1001，随机位 +1
    expect(c.slice(0, 10)).toBe(b.slice(0, 10))
    expect(c > b).toBe(true)
  })

  test('Monotonic：新毫秒重抽全新随机数（同毫秒递增不消耗随机源）', () => {
    let t = 1000
    const draws = [
      Uint8Array.from({ length: 10 }, () => 0x00),
      Uint8Array.from({ length: 10 }, () => 0xff),
    ]
    let i = 0
    const next = monotonicUlid(() => draws[i++ % 2], () => t)
    const a = next() // t=1000，抽 draws[0]（全 0）
    const b = next() // 同毫秒 → 随机位 +1（不抽取）
    expect(ulidTimeOf(b)).toBe(1000)
    t = 2000
    const c = next() // 新毫秒 → 抽 draws[1]（全 Z）
    expect(ulidTimeOf(c)).toBe(2000)
    expect(c.slice(10)).toBe('ZZZZZZZZZZZZZZZZ')
    expect(c > b).toBe(true)
  })
})

describe('generateBatch（v4 / v7 / ULID 统一入口，D6）', () => {
  test('v4 与 generateUuids 行为一致（含格式与注入随机源）', () => {
    const a = generateBatch(3, 'v4', 'upper', { random: seqRandom(9) })
    const b = generateUuids(3, 'upper', seqRandom(9))
    expect(a).toEqual(b)
    expect(a.every((u) => u === u.toUpperCase())).toBe(true)
  })

  test('ULID 批量：Monotonic 开启时固定时间 100 个唯一', () => {
    const list = generateBatch(100, 'ulid', 'standard', { now: () => 1000, random: () => new Uint8Array(10), monotonic: true })
    expect(new Set(list).size).toBe(100)
    list.forEach((u) => expect(u).toMatch(ULID_RE))
  })

  test('ULID 批量：Monotonic 关闭时逐个独立随机（真实熵源唯一）', () => {
    const list = generateBatch(100, 'ulid')
    expect(new Set(list).size).toBe(100)
  })

  test('数量越界收敛 1–100（v7）', () => {
    expect(generateBatch(0, 'v7').length).toBe(1)
    expect(generateBatch(500, 'v7').length).toBe(100)
    expect(generateBatch('abc', 'v7').length).toBe(1)
  })

  test('opts.now 支持数字（固定值）', () => {
    const [u] = generateBatch(1, 'v7', 'standard', { now: 1780000000000, random: () => new Uint8Array(16) })
    expect(parseInt(u.replace(/-/g, '').slice(0, 12), 16)).toBe(1780000000000)
  })
})
