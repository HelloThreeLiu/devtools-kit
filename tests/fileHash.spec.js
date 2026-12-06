import { describe, expect, test } from 'vitest'
import { bytesFmt, crc32Finish, crc32Init, crc32Update, FORMAT_ALGOS, groupByAlgoHash } from '../src/utils/convert/fileHash.js'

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

describe('groupByAlgoHash 多文件对比分组（R2.4 W14）', () => {
  const mk = (name, md5) => ({ name, algos: { md5 } })

  test('重复组在前（组大小降序）、唯一组按首文件名排序', () => {
    const files = [
      mk('c.bin', 'h2'),
      mk('a.bin', 'h1'),
      mk('b.bin', 'h1'),
      mk('d.bin', 'h1'),
      mk('e.bin', 'h3'),
    ]
    const { dup, unique } = groupByAlgoHash(files, 'md5')
    expect(dup.length).toBe(1)
    expect(dup[0].hash).toBe('h1')
    expect(dup[0].files.map((f) => f.name)).toEqual(['a.bin', 'b.bin', 'd.bin'])
    expect(unique.length).toBe(2)
    expect(unique.map((g) => g.files[0].name)).toEqual(['c.bin', 'e.bin'])
  })

  test('无基准算法结果的文件不进组（missing 入参口径）', () => {
    const files = [mk('x.bin', 'h1'), { name: 'no-algo.bin', algos: {} }]
    const { dup, unique } = groupByAlgoHash(files, 'md5')
    expect(dup.length).toBe(0)
    expect(unique.length).toBe(1)
    expect(unique[0].files[0].name).toBe('x.bin')
  })

  test('空入参 / 未知算法 → 两组皆空', () => {
    expect(groupByAlgoHash([], 'md5')).toEqual({ dup: [], unique: [] })
    expect(groupByAlgoHash([mk('a.bin', 'h1')], 'sha3')).toEqual({ dup: [], unique: [] })
  })

  test('zh 排序：唯一组按首文件名中文拼音语境排序稳定', () => {
    const files = [mk('乙.bin', 'u'), mk('甲.bin', 'v')]
    const { unique } = groupByAlgoHash(files, 'md5')
    // localeCompare zh 稳定排序（不断言具体先后，仅断言确定性）
    const once = groupByAlgoHash(files, 'md5').unique
    expect(unique).toEqual(once)
  })
})
