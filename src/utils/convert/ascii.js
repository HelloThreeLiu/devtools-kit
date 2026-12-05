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
      hex: `0x${isAscii ? hex2(dec) : dec.toString(16).toUpperCase()}`,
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
