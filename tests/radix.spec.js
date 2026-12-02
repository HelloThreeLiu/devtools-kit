import { describe, expect, test } from 'vitest'
import { convertRadix, convertRadixFractional, hexToText, MAX_FRAC_DIGITS, textToHex } from '../src/utils/convert/radix.js'

describe('进制转换（PRD 4.3.5）', () => {
  test('255 → 各进制结果', () => {
    const r = convertRadix('255', 10)
    expect(r.ok).toBe(true)
    expect(r.outputs.bin).toBe('11111111')
    expect(r.outputs.oct).toBe('377')
    expect(r.outputs.hex).toBe('ff')
  })

  test('前缀自动识别优先于所选进制', () => {
    const r = convertRadix('0xff', 10)
    expect(r.ok).toBe(true)
    expect(r.base).toBe(16)
    expect(r.detected).toBe(true)
    expect(r.outputs.dec).toBe('255')
    expect(r.warning).toContain('识别到前缀')
  })

  test('0b / 0o 前缀', () => {
    expect(convertRadix('0b101', 10).outputs.dec).toBe('5')
    expect(convertRadix('0o17', 10).outputs.dec).toBe('15')
  })

  test('负数', () => {
    const r = convertRadix('-42', 10)
    expect(r.outputs.hex).toBe('-2a')
    expect(r.outputs.bin).toBe('-101010')
  })

  test('大数 BigInt 精确（PRD 验收：9007199254740993）', () => {
    const r = convertRadix('9007199254740993', 10)
    expect(r.ok).toBe(true)
    expect(r.outputs.dec).toBe('9007199254740993')
    expect(r.warning).toContain('安全整数')
  })

  test('36 进制只读输出', () => {
    expect(convertRadix('255', 10).outputs.b36).toBe('73')
  })

  test('非法字符按所选进制报错', () => {
    const r = convertRadix('129', 2)
    expect(r.ok).toBe(false)
    expect(r.error).toContain('二进制')
  })

  test('16 进制接受字母', () => {
    expect(convertRadix('deadbeef', 16).outputs.hex).toBe('deadbeef')
  })

  test('纯文本报错', () => {
    const r = convertRadix('hello', 10)
    expect(r.ok).toBe(false)
  })

  test('空输入', () => {
    expect(convertRadix('', 10).empty).toBe(true)
  })
})

/* ---------- R2.2：小数进制（精确有理数 + 52 位截断） ---------- */

describe('convertRadixFractional：精确向量（验收 19.625 ↔ 10011.101）', () => {
  test('十进制 19.625 → 二进制 10011.101 精确、八进制 23.5、十六进制 13.a', () => {
    const r = convertRadixFractional('19.625', 10)
    expect(r.ok).toBe(true)
    expect(r.isInteger).toBe(false)
    expect(r.outputs.bin.text).toBe('10011.101')
    expect(r.outputs.bin.exact).toBe(true)
    expect(r.outputs.oct.text).toBe('23.5')
    expect(r.outputs.hex.text).toBe('13.a')
    expect(r.outputs.dec.text).toBe('19.625')
  })

  test('反向：二进制 10011.101 → 十进制 19.625 精确（双向验收）', () => {
    const r = convertRadixFractional('10011.101', 2)
    expect(r.ok).toBe(true)
    expect(r.outputs.dec.text).toBe('19.625')
    expect(r.outputs.hex.text).toBe('13.a')
    expect(r.exact).toBe(true)
  })

  test('负号作用于整体：-19.625 → -10011.101', () => {
    const r = convertRadixFractional('-19.625', 10)
    expect(r.outputs.bin.text).toBe('-10011.101')
    expect(r.outputs.dec.text).toBe('-19.625')
  })

  test('前缀与小数共存：0x13.a（自动识别十六进制）', () => {
    const r = convertRadixFractional('0x13.a', 10)
    expect(r.ok).toBe(true)
    expect(r.detected).toBe(true)
    expect(r.base).toBe(16)
    expect(r.outputs.dec.text).toBe('19.625')
    expect(r.outputs.bin.text).toBe('10011.101')
  })

  test('省略侧：.5 与 19. 均可解析（空侧按 0）', () => {
    expect(convertRadixFractional('.5', 10).outputs.bin.text).toBe('0.1')
    expect(convertRadixFractional('19.', 10).outputs.dec.text).toBe('19')
    expect(convertRadixFractional('19.', 10).isInteger).toBe(true)
  })

  test('前导零语义：0.0625 → 二进制 0.0001（den = 进制⁴）', () => {
    const r = convertRadixFractional('0.0625', 10)
    expect(r.outputs.bin.text).toBe('0.0001')
    expect(r.outputs.bin.exact).toBe(true)
  })

  test('整数输入走同一入口：255 精确、isInteger、小数点不出现', () => {
    const r = convertRadixFractional('255', 10)
    expect(r.ok).toBe(true)
    expect(r.isInteger).toBe(true)
    expect(r.outputs.bin.text).toBe('11111111')
    expect(r.outputs.hex.text).toBe('ff')
    expect(r.outputs.bin.text).not.toContain('.')
  })

  test('BigInt 大整数 + 小数混合：123456789012345678901234567890.5 精确', () => {
    const r = convertRadixFractional('123456789012345678901234567890.5', 10)
    expect(r.ok).toBe(true)
    expect(r.outputs.bin.text).toMatch(/\.1$/)
    expect(r.outputs.dec.text).toBe('123456789012345678901234567890.5')
    expect(r.exact).toBe(true)
  })

  test('输出小数去除尾随零：19.500 → 二进制 10011.1（非 10011.10000…）', () => {
    expect(convertRadixFractional('19.500', 10).outputs.bin.text).toBe('10011.1')
  })
})

describe('convertRadixFractional：循环小数截断（验收）', () => {
  test('0.1 十进制 → 二进制循环：截断至 52 位并标注 truncatedAt', () => {
    const r = convertRadixFractional('0.1', 10)
    expect(r.ok).toBe(true)
    expect(r.exact).toBe(false)
    const frac = r.outputs.bin.text.slice(2) // 0. 之后
    expect(frac.length).toBe(MAX_FRAC_DIGITS)
    expect(r.outputs.bin.exact).toBe(false)
    expect(r.outputs.bin.truncatedAt).toBe(MAX_FRAC_DIGITS)
    expect(r.outputs.bin.text.startsWith('0.0001' + '1001'.repeat(12))).toBe(true)
  })

  test('0.1 → 八进制 / 十六进制同为循环截断', () => {
    const r = convertRadixFractional('0.1', 10)
    expect(r.outputs.oct.truncatedAt).toBe(MAX_FRAC_DIGITS)
    expect(r.outputs.hex.truncatedAt).toBe(MAX_FRAC_DIGITS)
    expect(r.notes.length).toBeGreaterThan(0)
  })

  test('截断值反向解析误差可见（不静默装作精确）', () => {
    const r = convertRadixFractional('0.1', 10)
    const back = convertRadixFractional(r.outputs.bin.text, 2)
    expect(back.outputs.dec.text).not.toBe('0.1')
  })
})

describe('convertRadixFractional：报错（含原因）', () => {
  test('双小数点 / 非法数字 / 空输入 / 仅小数点', () => {
    expect(convertRadixFractional('1.2.3', 10).error).toContain('小数点')
    expect(convertRadixFractional('1a.5', 10).error).toContain('a')
    expect(convertRadixFractional('10.2', 2).error).toContain('2')
    expect(convertRadixFractional('', 10).empty).toBe(true)
    expect(convertRadixFractional('.', 10).error).toBeTruthy()
    expect(convertRadixFractional('zz', 16).error).toBeTruthy()
  })

  test('MAX_FRAC_DIGITS = 52（IEEE 754 双精度尾数口径）', () => {
    expect(MAX_FRAC_DIGITS).toBe(52)
  })
})

/* ---------- R2.2：Hex ↔ UTF-8 文本 ---------- */

describe('textToHex（验收：你好 → E4BDA0E5A5BD）', () => {
  test('连续格式（默认）', () => {
    expect(textToHex('你好').hex).toBe('E4BDA0E5A5BD')
    expect(textToHex('你好').byteLen).toBe(6)
  })

  test('空格分隔与 0x 前缀格式', () => {
    expect(textToHex('你好', { format: 'spaced' }).hex).toBe('E4 BD A0 E5 A5 BD')
    expect(textToHex('你好', { format: 'prefixed' }).hex).toBe('0xE4 0xBD 0xA0 0xE5 0xA5 0xBD')
  })

  test('ASCII 与 Emoji 混合（UTF-8 多字节）', () => {
    const r = textToHex('Hi👍')
    expect(r.byteLen).toBe(2 + 4)
    expect(hexToText(r.hex).text).toBe('Hi👍')
  })

  test('空输入返回 empty', () => {
    expect(textToHex('').empty).toBe(true)
  })
})

describe('hexToText（验收：E4BDA0E5A5BD → 你好）', () => {
  test('大写 / 小写 / 混合均可', () => {
    expect(hexToText('E4BDA0E5A5BD').text).toBe('你好')
    expect(hexToText('e4bda0e5a5bd').text).toBe('你好')
  })

  test('容忍空格 / 逗号 / 0x 前缀（验收）', () => {
    expect(hexToText('E4 BD A0 E5 A5 BD').text).toBe('你好')
    expect(hexToText('E4,BD,A0,E5,A5,BD').text).toBe('你好')
    expect(hexToText('0xE4 0xBD 0xA0 0xE5 0xA5 0xBD').text).toBe('你好')
    expect(hexToText('E4\r\nBD\tA0E5A5BD').text).toBe('你好')
  })

  test('往返一致：任意 UTF-8 文本 text→hex→text', () => {
    const samples = ['你好，世界！', 'Hello 世界 \n 换行', '👍🚀 emoji', 'a']
    for (const s of samples) {
      expect(hexToText(textToHex(s).hex).text).toBe(s)
    }
  })

  test('奇数长度报错含原因（验收）', () => {
    const r = hexToText('E4B')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('奇数')
  })

  test('非法字符报错含位置', () => {
    const r = hexToText('E4BDG0')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('G')
    expect(r.error).toContain('5') // 第 5 个字符
  })

  test('剥离噪声后为空 → empty；纯空格输入 → empty', () => {
    expect(hexToText('').empty).toBe(true)
    expect(hexToText('  ,,\t').empty).toBe(true)
  })

  test('不是有效 UTF-8 序列 → 报错不崩溃', () => {
    const r = hexToText('FF')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('UTF-8')
  })
})
