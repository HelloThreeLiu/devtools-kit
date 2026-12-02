import { describe, expect, test } from 'vitest'
import {
  UNIT_CATEGORIES,
  baseUnitOf,
  convert,
  convertAll,
  formatResult,
  parseHistInput,
  parseInput,
  unitOf,
} from '../src/utils/convert/unitConvert.js'

describe('数据表完整性', () => {
  test('九类齐全、类别内 id 不重复、每类恰有一个 factor=1 基准单位', () => {
    expect(UNIT_CATEGORIES.map((c) => c.id)).toEqual([
      'length', 'area', 'weight', 'temperature', 'data', 'data-si', 'data-iec', 'rate', 'time',
    ])
    for (const c of UNIT_CATEGORIES) {
      const ids = c.units.map((x) => x.id)
      expect(new Set(ids).size).toBe(ids.length)
      const base = c.units.filter((x) => typeof x.factor === 'number' && x.factor === 1)
      expect(base, c.id).toHaveLength(1)
    }
  })

  test('数据大小三口径：常用 1024（默认，日常习惯）/ SI 1000 / IEC 严格（真机反馈反-4）', () => {
    const data = UNIT_CATEGORIES.find((c) => c.id === 'data')
    expect(data.segLabel).toBe('常用（1024）')
    expect(data.units.find((x) => x.id === 'kb').note).toBe('×1024')
    expect(data.units).toHaveLength(6)
    const si = UNIT_CATEGORIES.find((c) => c.id === 'data-si')
    expect(si.segLabel).toBe('十进制（1000）')
    expect(si.units.find((x) => x.id === 'kb').note).toBe('×1000')
    expect(si.units).toHaveLength(6)
    const iec = UNIT_CATEGORIES.find((c) => c.id === 'data-iec')
    expect(iec.segLabel).toBe('IEC（1024 严格）')
    expect(iec.units.find((x) => x.id === 'kib').note).toBe('×1024')
    expect(iec.units).toHaveLength(6)
    // 数据大小只保留 bit 基础单位，比特倍数（Kb/Mb/Gb）移入网络速率（真机反馈反-5 修订）
    for (const id of ['data', 'data-si', 'data-iec']) {
      expect(unitOf(id, 'bit').symbol).toBe('bit')
      expect(() => unitOf(id, 'kbit')).toThrow(TypeError)
    }
  })

  test('网络速率独立类别：全系 1000 进位（传输率惯例），比特/字节系以 8 bit = 1 B 衔接', () => {
    const rate = UNIT_CATEGORIES.find((c) => c.id === 'rate')
    expect(rate.name).toBe('网络速率')
    expect(rate.units).toHaveLength(10)
    expect(convert('rate', 1, 'mbps', 'bps')).toBe(1e6)
    expect(convert('rate', 1, 'gbps', 'mbps')).toBe(1000)
    // 经典场景：百兆宽带（100 Mb/s）的理论下载速度 12.5 MB/s
    expect(convert('rate', 100, 'mbps', 'MBps')).toBe(12.5)
    expect(convert('rate', 8, 'bps', 'Bps')).toBe(1)
    expect(convert('rate', 1, 'MBps', 'kbps')).toBe(8000)
  })

  test('baseUnitOf / unitOf', () => {
    expect(baseUnitOf('length')).toBe('m')
    expect(baseUnitOf('data')).toBe('b')
    expect(baseUnitOf('rate')).toBe('bps')
    expect(baseUnitOf('temperature')).toBe('c')
    expect(baseUnitOf('area')).toBe('m2')
    expect(baseUnitOf('weight')).toBe('kg')
    expect(baseUnitOf('time')).toBe('s')
    expect(unitOf('data-iec', 'gib').symbol).toBe('GiB')
    expect(() => baseUnitOf('speed')).toThrow(TypeError)
    expect(() => unitOf('length', 'xx')).toThrow(TypeError)
  })
})

describe('输入解析 parseInput', () => {
  test('接受整数 / 小数 / 负数 / 正号 / 科学计数法', () => {
    for (const s of ['1', '-2.5', '.5', '1e6', '-2.5E-3', '0', '+3']) {
      expect(parseInput(s).ok, s).toBe(true)
    }
    expect(parseInput('1e6').value).toBe(1000000)
    expect(parseInput('.5').value).toBe(0.5)
  })

  test('拒绝非数字、0x 字面量、千分位、Infinity 与溢出', () => {
    for (const s of ['abc', '12px', '1,000', '0x10', 'Infinity', 'NaN', '1e400']) {
      expect(parseInput(s).ok, s).toBe(false)
    }
    expect(parseInput('1e400').reason).toBeTruthy()
    expect(parseInput('').empty).toBe(true)
    expect(parseInput('   ').empty).toBe(true)
  })
})

describe('精确换算向量（定义精确值）', () => {
  test('长度', () => {
    expect(convert('length', 1, 'mi', 'm')).toBe(1609.344)
    expect(convert('length', 1, 'yd', 'm')).toBe(0.9144)
    expect(convert('length', 1, 'nmi', 'm')).toBe(1852)
    expect(convert('length', 1, 'in', 'm')).toBe(0.0254)
    expect(convert('length', 1, 'ft', 'in')).toBe(12)
    expect(convert('length', -1, 'mi', 'm')).toBe(-1609.344)
  })

  test('面积（含亩 2000/3）', () => {
    expect(convert('area', 1, 'ha', 'm2')).toBe(10000)
    expect(convert('area', 1, 'mu', 'm2')).toBeCloseTo(2000 / 3, 12)
    expect(convert('area', 1, 'ft2', 'm2')).toBe(0.09290304)
    expect(convert('area', 1, 'in2', 'mm2')).toBeCloseTo(645.16, 10)
    // 负值走有理引擎负分子路径（mu 分母 2000 带余除法）；1 m² = 3/2000 亩
    expect(convert('area', -1, 'm2', 'mu')).toBeCloseTo(-3 / 2000, 12)
  })

  test('重量', () => {
    expect(convert('weight', 1, 'lb', 'kg')).toBe(0.45359237)
    expect(convert('weight', 1, 'oz', 'kg')).toBe(0.028349523125)
    expect(convert('weight', 1, 't', 'kg')).toBe(1000)
    expect(convert('weight', 1, 'lb', 'oz')).toBe(16)
  })

  test('数据大小三口径换算（验收：常用口径 1 GB = 1024 MB）', () => {
    // 常用（1024 进位，默认）：字节系按日常习惯
    expect(convert('data', 1, 'gb', 'mb')).toBe(1024)
    expect(convert('data', 1, 'gb', 'b')).toBe(1073741824)
    expect(convert('data', 8, 'bit', 'b')).toBe(1)
    // 十进制（SI 1000）：硬盘标称
    expect(convert('data-si', 1, 'gb', 'mb')).toBe(1000)
    expect(convert('data-si', 1, 'gb', 'b')).toBe(1e9)
    // IEC 严格标注
    expect(convert('data-iec', 1, 'gib', 'b')).toBe(1073741824)
    expect(convert('data-iec', 1, 'gib', 'mib')).toBe(1024)
  })

  test('温度（仿射精确）', () => {
    expect(convert('temperature', -40, 'c', 'f')).toBe(-40)
    expect(convert('temperature', 100, 'c', 'f')).toBeCloseTo(212, 10)
    expect(convert('temperature', 37, 'c', 'f')).toBeCloseTo(98.6, 10)
    expect(convert('temperature', 0, 'c', 'k')).toBe(273.15)
    expect(convert('temperature', 32, 'f', 'c')).toBe(0)
    expect(convert('temperature', 0, 'k', 'c')).toBe(-273.15)
  })

  test('时间', () => {
    expect(convert('time', 1, 'h', 's')).toBe(3600)
    expect(convert('time', 1, 'week', 's')).toBe(604800)
    expect(convert('time', 1, 'd', 'min')).toBe(1440)
  })
})

describe('往返一致性', () => {
  test('每类抽样值 a→b→a 回到原值（全部单位两两组合）', () => {
    const cases = [
      ['length', -123.456],
      ['area', 7.5],
      ['weight', 0.123],
      ['temperature', -17.25],
      ['data', 987654321],
      ['rate', 1000],
      ['time', 42],
    ]
    for (const [cat, v] of cases) {
      const { units } = UNIT_CATEGORIES.find((c) => c.id === cat)
      for (const a of units) {
        for (const b of units) {
          const back = convert(cat, convert(cat, v, a.id, b.id), b.id, a.id)
          // 注：|v|≈1e9 时相邻双精度数间隔约 1.2e-7，「绝对差 < 5e-9」在数学上不可达
          //（如 v×1e12 的中间值需 58 位尾数，任何双精度实现首次换算必损失 ~1 ulp）。
          // 故以相对容差断言「往返保持 12 位有效数字」。
          expect(Math.abs(back - v)).toBeLessThanOrEqual(Math.abs(v) * 1e-12)
        }
      }
    }
  })
})

describe('convertAll', () => {
  test('含源单位行并标注 isSource', () => {
    const rows = convertAll('length', 1, 'm')
    expect(rows).toHaveLength(12)
    const src = rows.find((r) => r.isSource)
    expect(src.id).toBe('m')
    expect(src.value).toBe(1)
  })

  test('按 |value| 升序排列', () => {
    const vals = convertAll('length', 2, 'km').map((r) => Math.abs(r.value))
    expect([...vals].sort((a, b) => a - b)).toEqual(vals)
  })

  test('数据大小各口径互不相同且含源单位行', () => {
    // 常用口径：1 B → KB 为 1/1024（1024 进位）
    const common = convertAll('data', 1, 'b')
    expect(common.find((r) => r.id === 'kb').value).toBeCloseTo(1 / 1024, 12)
    expect(common.find((r) => r.id === 'b').isSource).toBe(true)
    // SI 口径：1 B → kB 为 1/1000（1000 进位）
    const si = convertAll('data-si', 1, 'b')
    expect(si.find((r) => r.id === 'kb').value).toBe(0.001)
    // IEC 口径：1 B → KiB 为 1/1024
    const iec = convertAll('data-iec', 1, 'b')
    expect(iec.find((r) => r.id === 'kib').value).toBeCloseTo(1 / 1024, 12)
  })

  test('非法入参抛 TypeError', () => {
    expect(() => convert('speed', 1, 'a', 'b')).toThrow(TypeError)
    expect(() => convert('length', 1, 'xx', 'm')).toThrow(TypeError)
    expect(() => convert('length', NaN, 'm', 'km')).toThrow(TypeError)
    expect(() => convertAll('length', 1, 'xx')).toThrow(TypeError)
    expect(() => convertAll('length', NaN, 'm')).toThrow(TypeError)
  })
})

describe('formatResult（设计 §5）', () => {
  test('12 位有效数字、去尾零、整数无小数点', () => {
    expect(formatResult(1609.344)).toBe('1609.344')
    expect(formatResult(1 / 3)).toBe('0.333333333333')
    expect(formatResult(2)).toBe('2')
    expect(formatResult(0.001)).toBe('0.001')
    expect(formatResult(0)).toBe('0')
    expect(formatResult(-40)).toBe('-40')
    expect(formatResult(123456789012)).toBe('123456789012')
  })

  test('科学计数法阈值（≥1e15 或 <1e-9）', () => {
    expect(formatResult(1.5e18)).toBe('1.5e+18')
    expect(formatResult(3.2e-12)).toBe('3.2e-12')
    expect(formatResult(-3.2e-12)).toBe('-3.2e-12')
    expect(formatResult(1e15)).toBe('1e+15')
    expect(formatResult(999999999999999)).toBe('1000000000000000')
    expect(formatResult(1e-9)).toBe('1e-9')
    expect(formatResult(1e-10)).toBe('1e-10')
  })
})

describe('parseHistInput（历史串「数值 [单位符号]」）', () => {
  test('数值 + 符号（符号或 id 均可）', () => {
    expect(parseHistInput('1 mi', 'length')).toEqual({ value: 1, unitId: 'mi' })
    expect(parseHistInput('-2.5 °C', 'temperature')).toEqual({ value: -2.5, unitId: 'c' })
    expect(parseHistInput('1e3 GiB', 'data-iec')).toEqual({ value: 1000, unitId: 'gib' })
    expect(parseHistInput('3 m2', 'area')).toEqual({ value: 3, unitId: 'm2' })
  })

  test('仅数值 → unitId 为 null', () => {
    expect(parseHistInput('42', 'length')).toEqual({ value: 42, unitId: null })
  })

  test('符号不在本类别 → unitId 为 null（回退当前选择）', () => {
    expect(parseHistInput('1 mi', 'data')).toEqual({ value: 1, unitId: null })
  })

  test('空串 / 非法串返回 null', () => {
    expect(parseHistInput('', 'length')).toBeNull()
    expect(parseHistInput('abc', 'length')).toBeNull()
    expect(parseHistInput('abc def', 'length')).toBeNull()
  })
})
