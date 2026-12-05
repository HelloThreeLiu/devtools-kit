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
