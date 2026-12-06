import { describe, expect, test } from 'vitest'
import { createHash } from 'node:crypto'
import { md5Hex, md5HexBytes } from '../src/utils/md5.js'
import mockServices from '../src/utils/services-mock.js'
import { composeSalt, md5Short, randomString, saltRuleText } from '../src/utils/convert/hash.js'

describe('MD5 纯 JS 实现（RFC 1321 标准向量）', () => {
  test('空串', () => {
    expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e')
  })

  test('abc（PRD 4.3.6 验收）', () => {
    expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72')
  })

  test('中文（UTF-8 编码，与 node:crypto 对齐）', () => {
    expect(md5Hex('你好')).toBe('7eca689f0d3389d9dea66ae112e5cfd7')
  })

  test('跨 64 字节块的长文本', () => {
    const r1 = md5Hex('a'.repeat(64))
    const r2 = md5Hex('a'.repeat(128))
    expect(r1).not.toBe(r2)
    expect(r1).toMatch(/^[0-9a-f]{32}$/)
  })
})

describe('services.hash（mock：Web Crypto + MD5）', () => {
  const VECTORS = {
    '': {
      md5: 'd41d8cd98f00b204e9800998ecf8427e',
      sha1: 'da39a3ee5e6b4b0d3255bfef95601890afd80709',
      sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      sha512: 'cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e',
    },
    abc: {
      md5: '900150983cd24fb0d6963f7d28e17f72',
      sha1: 'a9993e364706816aba3e25717850c26c9cd0d89d',
      sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      sha512: 'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
    },
  }

  for (const [text, expected] of Object.entries(VECTORS)) {
    for (const algo of ['md5', 'sha1', 'sha256', 'sha512']) {
      test(`${algo}("${text || '空串'}") 标准向量`, async () => {
        expect(await mockServices.hash(text, algo)).toBe(expected[algo])
      })
    }
  }

  test('中文 UTF-8 编码后哈希', async () => {
    expect(await mockServices.hash('你好', 'sha256')).toBe(
      await mockServices.hash('你好', 'sha256'),
    )
    expect(await mockServices.hash('你好', 'md5')).toMatch(/^[0-9a-f]{32}$/)
  })

  test('不支持的算法抛错', async () => {
    await expect(mockServices.hash('abc', 'sha3')).rejects.toThrow()
  })
})

describe('R1.3 md5Short（MD5 16 位：32 位摘要 0 基 slice(8,24)）', () => {
  test('123456 → 49ba59abbe56e057（与第三方 16 位工具口径一致）', () => {
    expect(md5Short('e10adc3949ba59abbe56e057f20f883e')).toBe('49ba59abbe56e057')
  })

  test('admin → 7a57a5a743894a0e', () => {
    expect(md5Short('21232f297a57a5a743894a0e4a801fc3')).toBe('7a57a5a743894a0e')
  })

  test('abc → 3cd24fb0d6963f7d', () => {
    expect(md5Short('900150983cd24fb0d6963f7d28e17f72')).toBe('3cd24fb0d6963f7d')
  })

  test('大小写与首尾空白归一', () => {
    expect(md5Short(' 900150983CD24FB0D6963F7D28E17F72\n')).toBe('3cd24fb0d6963f7d')
  })

  test('非法入参（非 32 位十六进制）返回空串', () => {
    for (const v of ['', '   ', 'abc', '900150983cd24fb0d6963f7d28e17f7', '900150983cd24fb0d6963f7d28e17f722', '不可用', null, undefined]) {
      expect(md5Short(v), String(v)).toBe('')
    }
  })
})

describe('R1.3 composeSalt（Salt 前缀 / 后缀拼接）', () => {
  test('前缀 / 后缀两种模式', () => {
    expect(composeSalt('abc', 'xyz', 'prefix')).toBe('xyzabc')
    expect(composeSalt('abc', 'xyz', 'suffix')).toBe('abcxyz')
  })

  test('salt 为空（空串 / null / undefined）原文返回', () => {
    expect(composeSalt('abc', '', 'prefix')).toBe('abc')
    expect(composeSalt('abc', null, 'suffix')).toBe('abc')
    expect(composeSalt('abc', undefined)).toBe('abc')
  })

  test('salt 本身保留空白（原样拼接，不 trim）', () => {
    expect(composeSalt('abc', ' x ', 'prefix')).toBe(' x abc')
  })

  test('拼接后摘要与 node:crypto 第三方复算一致（验收：前缀/后缀可手工复算）', async () => {
    const pre = await mockServices.hash(composeSalt('abc', 's1', 'prefix'), 'md5')
    expect(pre).toBe(createHash('md5').update('s1abc').digest('hex'))
    const suf = await mockServices.hash(composeSalt('abc', 's1', 'suffix'), 'md5')
    expect(suf).toBe(createHash('md5').update('abcs1').digest('hex'))
  })
})

describe('R1.3 saltRuleText（拼接规则明示）', () => {
  test('未启用 / 前缀 / 后缀三种文案', () => {
    expect(saltRuleText('', 'prefix')).toBe('未启用 Salt：直接计算原文摘要')
    expect(saltRuleText('s', 'prefix')).toBe('md5/sha(Salt + 文本)')
    expect(saltRuleText('s', 'suffix')).toBe('md5/sha(文本 + Salt)')
  })
})

describe('R1.3 randomString（随机字符串，crypto 熵源 + 拒绝采样）', () => {
  test('16 / 32 位，字符集 A–Z a–z 0–9', () => {
    for (const n of [16, 32]) {
      const s = randomString(n)
      expect(s).toHaveLength(n)
      expect(s).toMatch(/^[A-Za-z0-9]+$/)
    }
  })

  test('默认 16 位', () => {
    expect(randomString()).toHaveLength(16)
  })

  test('越界收敛：0 → 1、999 → 64、非法 → 16', () => {
    expect(randomString(0)).toHaveLength(1)
    expect(randomString(999)).toHaveLength(64)
    expect(randomString('abc')).toHaveLength(16)
  })

  test('注入固定随机源输出确定（合法字节按序映射）', () => {
    // 0→A 1→B 61→9（字母表 52–61 为数字）62→A（62 % 62 = 0）
    expect(randomString(4, () => Uint8Array.from([0, 1, 61, 62]))).toBe('AB9A')
    expect(randomString(16, () => new Uint8Array(16))).toBe('A'.repeat(16))
  })

  test('拒绝采样：≥ 248 的字节被剔除，不产生模偏差输出', () => {
    // 250 / 251 被剔除，仅 3→D、4→E 参与映射
    expect(randomString(2, () => Uint8Array.from([250, 3, 251, 4]))).toBe('DE')
  })

  test('注入源持续返回无效字节（空数组）→ 抛错而非死循环（v1.2 审查 M-2）', () => {
    expect(() => randomString(16, () => new Uint8Array(0))).toThrow(/随机源/)
  })

  test('连续生成不重复（真实熵源抽查 20 次）', () => {
    const set = new Set(Array.from({ length: 20 }, () => randomString(16)))
    expect(set.size).toBe(20)
  })
})

describe('md5HexBytes 字节入口（R2.4 W14：mock 二进制路径消歧）', () => {
  test('标准向量：字节入口与字符串入口一致', () => {
    const enc = (s) => new TextEncoder().encode(s)
    expect(md5HexBytes(enc('abc'))).toBe(md5Hex('abc'))
    expect(md5HexBytes(enc('abc'))).toBe('900150983cd24fb0d6963f7d28e17f72')
  })

  test('二进制字节（含 0x80–0xff）不再经 UTF-8 重编码失真', () => {
    const bin = new Uint8Array(Array.from({ length: 256 }, (_, i) => i))
    // 与 node:crypto 权威对拍
    expect(md5HexBytes(bin)).toBe(createHash('md5').update(bin).digest('hex'))
  })

  test('md5Hex(str) 委托后行为不变（含空串与中文）', () => {
    expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e')
    expect(md5Hex('你好')).toBe(md5HexBytes(new TextEncoder().encode('你好')))
  })
})
