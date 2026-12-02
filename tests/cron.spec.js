import { describe, expect, test } from 'vitest'
import { parseCron } from '../src/utils/convert/cron.js'

describe('parseCron：布局与字段集合', () => {
  test('5 段标准布局（分 时 日 月 周）', () => {
    const r = parseCron('30 9 1 * *')
    expect(r.ok).toBe(true)
    expect(r.layout).toEqual(['minute', 'hour', 'dom', 'month', 'dow'])
    expect(r.fields.map((f) => f.name)).toEqual(['分', '时', '日', '月', '周'])
    expect(r.fields[0].values).toEqual([30])
    expect(r.fields[2].values).toEqual([1])
    expect(r.fields[3].wildcard).toBe(true)
    expect(r.fields[4].wildcard).toBe(true)
  })

  test('6 段 Quartz 布局（秒 分 时 日 月 周）', () => {
    const r = parseCron('0 30 9 1 * ?', { mode: 'quartz' })
    expect(r.ok).toBe(true)
    expect(r.layout).toEqual(['second', 'minute', 'hour', 'dom', 'month', 'dow'])
    expect(r.fields[0].values).toEqual([0])
  })

  test('7 段含年字段', () => {
    const r = parseCron('0 0 0 1 1 ? 2028', { mode: 'quartz' })
    expect(r.ok).toBe(true)
    expect(r.layout).toEqual(['second', 'minute', 'hour', 'dom', 'month', 'dow', 'year'])
    expect(r.fields[6].values).toEqual([2028])
  })

  test('步进：*/15 → [0,15,30,45]，kind=step', () => {
    const r = parseCron('*/15 * * * *')
    expect(r.fields[0].values).toEqual([0, 15, 30, 45])
    expect(r.fields[0].kind).toBe('step')
    expect(r.fields[0].wildcard).toBe(false)
  })

  test('n/s 语义 = n 起至 max 步进 s（对拍 crontab.guru：5/15 → 5,20,35,50）', () => {
    expect(parseCron('5/15 * * * *').fields[0].values).toEqual([5, 20, 35, 50])
  })

  test('区间步进 1-5/2 → [1,3,5]', () => {
    expect(parseCron('1-5/2 * * * *').fields[0].values).toEqual([1, 3, 5])
  })

  test('列表去重排序 5,3,5,1 → [1,3,5]，kind=list', () => {
    const r = parseCron('30 9 5,3,5,1 * *')
    expect(r.fields[2].values).toEqual([1, 3, 5])
    expect(r.fields[2].kind).toBe('list')
  })

  test('标准模式周编号：0 与 7 均为周日（归一去重）', () => {
    expect(parseCron('0 9 * * 7').fields[4].values).toEqual([0])
    expect(parseCron('0 9 * * 0').fields[4].values).toEqual([0])
    expect(parseCron('0 9 * * 0,7').fields[4].values).toEqual([0])
  })

  test('月名称：JAN,MAR → [1,3]；名称区间 JAN-MAR/2 → [1,3]', () => {
    expect(parseCron('0 0 1 JAN,MAR *').fields[3].values).toEqual([1, 3])
    expect(parseCron('0 0 1 JAN-MAR/2 *').fields[3].values).toEqual([1, 3])
  })

  test('周名称区间 MON-FRI → [1,2,3,4,5]', () => {
    expect(parseCron('0 9 * * MON-FRI').fields[4].values).toEqual([1, 2, 3, 4, 5])
  })
})

describe('parseCron：Quartz 模式语义', () => {
  test('? 为通配（dom）', () => {
    const r = parseCron('0 0 12 ? * 2', { mode: 'quartz' })
    expect(r.fields[3].wildcard).toBe(true)
  })

  test('Quartz 周编号：数字 1 = 周日（内部 0），2 = 周一（内部 1）', () => {
    expect(parseCron('0 0 0 ? * 1', { mode: 'quartz' }).fields[5].values).toEqual([0])
    expect(parseCron('0 0 0 ? * 2', { mode: 'quartz' }).fields[5].values).toEqual([1])
    expect(parseCron('0 0 0 ? * 7', { mode: 'quartz' }).fields[5].values).toEqual([6])
  })

  test('Quartz 名称 MON-FRI 与编号等价', () => {
    const a = parseCron('0 0 12 ? * MON-FRI', { mode: 'quartz' })
    const b = parseCron('0 0 12 ? * 2-6', { mode: 'quartz' })
    expect(a.fields[5].values).toEqual([1, 2, 3, 4, 5])
    expect(b.fields[5].values).toEqual([1, 2, 3, 4, 5])
  })

  test('日字段特殊项：L / L-3 / LW / 15W（specials 列表）', () => {
    expect(parseCron('0 0 0 L * ?', { mode: 'quartz' }).fields[3].specials).toEqual([{ type: 'L' }])
    expect(parseCron('0 0 0 L-3 * ?', { mode: 'quartz' }).fields[3].specials).toEqual([{ type: 'lastOffset', n: 3 }])
    expect(parseCron('0 0 0 LW * ?', { mode: 'quartz' }).fields[3].specials).toEqual([{ type: 'LW' }])
    expect(parseCron('0 0 0 15W * ?', { mode: 'quartz' }).fields[3].specials).toEqual([{ type: 'nearest', n: 15 }])
  })

  test('日字段特殊项逗号混排 L,15W', () => {
    const r = parseCron('0 0 0 L,15W * ?', { mode: 'quartz' })
    expect(r.fields[3].specials).toEqual([{ type: 'L' }, { type: 'nearest', n: 15 }])
    expect(r.fields[3].values).toEqual([])
  })

  test('周字段特殊项：6L → 最后一个周五；6#3 → 第 3 个周五（内部周五=5）', () => {
    expect(parseCron('0 0 0 ? * 6L', { mode: 'quartz' }).fields[5].specials).toEqual([{ type: 'lastDow', dow: 5 }])
    expect(parseCron('0 0 0 ? * 6#3', { mode: 'quartz' }).fields[5].specials).toEqual([{ type: 'nthDow', dow: 5, nth: 3 }])
  })

  test('周字段名称与特殊项混排 SUN,6#1', () => {
    const r = parseCron('0 0 0 ? * SUN,6#1', { mode: 'quartz' })
    expect(r.fields[5].values).toEqual([0])
    expect(r.fields[5].specials).toEqual([{ type: 'nthDow', dow: 5, nth: 1 }])
  })
})

describe('parseCron：别名（Vixie @）', () => {
  test('@daily / @hourly / @weekly / @monthly / @yearly / @annually / @midnight 展开', () => {
    expect(parseCron('@daily').fields.map((f) => f.values)).toEqual(parseCron('0 0 * * *').fields.map((f) => f.values))
    expect(parseCron('@midnight').fields.map((f) => f.values)).toEqual(parseCron('0 0 * * *').fields.map((f) => f.values))
    expect(parseCron('@hourly').fields[1].wildcard).toBe(true) // 分字段通配 → 每小时整点
    expect(parseCron('@hourly').fields[0].values).toEqual([0])
    expect(parseCron('@weekly').fields[4].values).toEqual([0])
    expect(parseCron('@monthly').fields[2].values).toEqual([1])
    expect(parseCron('@yearly').fields[3].values).toEqual([1])
    expect(parseCron('@annually').fields[3].values).toEqual([1])
  })

  test('@reboot 显式报错', () => {
    const r = parseCron('@reboot')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('@reboot')
  })
})

describe('parseCron：报错带字段位置（验收）', () => {
  const bad = (expr, mode) => parseCron(expr, mode ? { mode } : undefined)

  test('段数不合法（3 段 / 8 段 / 空串）', () => {
    expect(bad('* * *').error).toContain('段数')
    expect(bad('* * *').error).toContain('3 段')
    expect(bad('* * * * * * * *').error).toContain('8 段')
    expect(bad('').error).toContain('段数')
  })

  test('分钟 61：指出第 1 字段与范围 0–59', () => {
    expect(bad('61 * * * *').error).toContain('第 1 字段')
    expect(bad('61 * * * *').error).toContain('0–59')
  })

  test('小时 24：第 2 字段（时）', () => {
    expect(bad('0 24 * * *').error).toContain('第 2 字段')
  })

  test('日 32：第 3 字段（日）', () => {
    expect(bad('0 0 32 * *').error).toContain('第 3 字段')
  })

  test('月 13 与非法名称：第 4 字段（月）', () => {
    expect(bad('0 0 1 13 *').error).toContain('第 4 字段')
    expect(bad('0 0 1 ABC *').error).toContain('第 4 字段')
  })

  test('周 8（标准）：第 5 字段（周）范围 0–7', () => {
    expect(bad('0 9 * * 8').error).toContain('第 5 字段')
    expect(bad('0 9 * * 8').error).toContain('0–7')
  })

  test('Quartz 周编号 0 / 8 报错并提示 1–7', () => {
    expect(bad('0 0 0 ? * 0', 'quartz').error).toContain('1–7')
    expect(bad('0 0 0 ? * 8', 'quartz').error).toContain('1–7')
  })

  test('步进 0 报错', () => {
    expect(bad('*/0 * * * *').error).toContain('步进')
  })

  test('环绕区间 50-10 报错并建议逗号列举', () => {
    expect(bad('50-10 * * * *').error).toContain('50-10')
    expect(bad('50-10 * * * *').error).toContain('逗号')
  })

  test('标准模式使用 ? / L 报错并提示切换 Quartz', () => {
    expect(bad('0 0 * * ?').error).toContain('Quartz')
    expect(bad('0 0 L * *').error).toContain('Quartz')
  })

  test('? 用于非日字段报错', () => {
    expect(bad('? 0 0 ? * ?', 'quartz').error).toContain('?')
  })

  test('空项 / 负数 / 非法 token', () => {
    expect(bad('1,,2 * * * *').error).toBeTruthy()
    expect(bad('-5 * * * *').error).toBeTruthy()
    expect(bad('abc * * * *').error).toBeTruthy()
  })

  test('年份越界 1899 / 2201（范围 1970–2200）', () => {
    expect(bad('0 0 0 1 1 ? 1899', 'quartz').error).toContain('年')
    expect(bad('0 0 0 1 1 ? 2201', 'quartz').error).toContain('年')
  })

  test('报错统一结构 { ok:false, error }', () => {
    const r = bad('61 * * * *')
    expect(r.ok).toBe(false)
    expect(typeof r.error).toBe('string')
  })
})

describe('parseCron：字段解析文本（表格用）', () => {
  test('wild / value / range / step / list / special 六种 kind 的中文文本', () => {
    expect(parseCron('* * * * *').fields[0].text).toContain('任意')
    expect(parseCron('30 * * * *').fields[0].text).toContain('30')
    expect(parseCron('10-20 * * * *').fields[0].text).toContain('10 至 20')
    expect(parseCron('*/15 * * * *').fields[0].text).toContain('15')
    expect(parseCron('1,2,3 * * * *').fields[0].text).toContain('共 3 个值')
    const big = parseCron('* * * * *').fields[0] // 通配分钟 60 个值
    expect(big.text).toMatch(/60 个值/)
    expect(parseCron('0 0 0 L * ?', { mode: 'quartz' }).fields[3].text).toContain('最后一天')
  })

  test('周字段文本含内部归一号与名称（编号陷阱显式化）', () => {
    const t = parseCron('0 9 * * MON-FRI').fields[4].text
    expect(t).toContain('周一')
    expect(t).toContain('周五')
  })
})
