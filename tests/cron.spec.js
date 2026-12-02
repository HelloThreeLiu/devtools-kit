import { describe, expect, test } from 'vitest'
import { describeCron, nextFires, parseCron } from '../src/utils/convert/cron.js'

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

  test('段数不合法（3 段 / 8 段）；空串走空态而非报错（真机反馈）', () => {
    expect(bad('* * *').error).toContain('段数')
    expect(bad('* * *').error).toContain('3 段')
    expect(bad('* * * * * * * *').error).toContain('8 段')
    expect(bad('')).toEqual({ ok: false, empty: true })
    expect(bad('   ')).toEqual({ ok: false, empty: true })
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


/* ---------- Task 2：下次触发搜索（对拍 Linux crontab / crontab.guru 语义）与中文描述 ---------- */

const at = (y, mo, d, h, mi, s = 0) => new Date(y, mo - 1, d, h, mi, s)
const iso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}:${String(dt.getSeconds()).padStart(2, '0')}`

/** 统一断言：expr + 起点 → 期望触达时间串；opts: { mode, horizonYears } */
function fires(expr, now, expected, opts = {}) {
  const r = parseCron(expr, { mode: opts.mode ?? 'vixie' })
  if (!r.ok) throw new Error(`语料解析失败 ${expr}: ${r.error}`)
  const out = nextFires(r, now.getTime(), { count: expected.length, horizonYears: opts.horizonYears })
  expect(out.items.map(iso), `${expr}`).toEqual(expected)
}

const NOW = at(2026, 12, 2, 10, 7, 30) // 2026-12-02（周三）10:07:30

describe('nextFires：标准 5 段（Vixie 语义）', () => {
  test('01 `0 9 * * 1-5` 工作日 09:00（验收）', () => {
    fires('0 9 * * 1-5', NOW, [
      '2026-12-03 09:00:00', '2026-12-04 09:00:00', '2026-12-07 09:00:00', '2026-12-08 09:00:00', '2026-12-09 09:00:00',
    ])
  })

  test('02 `*/15 * * * *` 步进（验收）', () => {
    fires('*/15 * * * *', NOW, [
      '2026-12-02 10:15:00', '2026-12-02 10:30:00', '2026-12-02 10:45:00', '2026-12-02 11:00:00', '2026-12-02 11:15:00',
    ])
  })

  test('03 `30 4 * * *` 每天 04:30（now 之后 → 明日起）', () => {
    fires('30 4 * * *', NOW, [
      '2026-12-03 04:30:00', '2026-12-04 04:30:00', '2026-12-05 04:30:00', '2026-12-06 04:30:00', '2026-12-07 04:30:00',
    ])
  })

  test('04 `30 4 1,15 * 5` 日/周受限取 OR（Vixie 经典语义）', () => {
    fires('30 4 1,15 * 5', at(2026, 12, 2, 10, 0), [
      '2026-12-04 04:30:00', '2026-12-11 04:30:00', '2026-12-15 04:30:00', '2026-12-18 04:30:00', '2026-12-25 04:30:00',
    ])
  })

  test('05 `0 0 * * 0` 每周日', () => {
    fires('0 0 * * 0', NOW, [
      '2026-12-06 00:00:00', '2026-12-13 00:00:00', '2026-12-20 00:00:00', '2026-12-27 00:00:00', '2027-01-03 00:00:00',
    ])
  })

  test('06 `0 0 29 2 *` 2 月 29 日（闰年，20 年窗口）', () => {
    fires('0 0 29 2 *', NOW, [
      '2028-02-29 00:00:00', '2032-02-29 00:00:00', '2036-02-29 00:00:00', '2040-02-29 00:00:00', '2044-02-29 00:00:00',
    ], { horizonYears: 20 })
  })

  test('07 `@daily` 别名', () => {
    fires('@daily', NOW, [
      '2026-12-03 00:00:00', '2026-12-04 00:00:00', '2026-12-05 00:00:00', '2026-12-06 00:00:00', '2026-12-07 00:00:00',
    ])
  })

  test('08 `@hourly` 整点', () => {
    fires('@hourly', NOW, [
      '2026-12-02 11:00:00', '2026-12-02 12:00:00', '2026-12-02 13:00:00', '2026-12-02 14:00:00', '2026-12-02 15:00:00',
    ])
  })

  test('09 `59 23 31 * *` 31 号 23:59（无 31 的月自动跳过）', () => {
    fires('59 23 31 * *', NOW, [
      '2026-12-31 23:59:00', '2027-01-31 23:59:00', '2027-03-31 23:59:00', '2027-05-31 23:59:00', '2027-07-31 23:59:00',
    ])
  })

  test('10 `*/5 0 * * *` 步进×受限小时（扫完当日回落次日）', () => {
    fires('*/5 0 * * *', NOW, [
      '2026-12-03 00:00:00', '2026-12-03 00:05:00', '2026-12-03 00:10:00', '2026-12-03 00:15:00', '2026-12-03 00:20:00',
    ])
  })

  test('11 `0 12 * * MON` 名称（标准模式）周一正午', () => {
    fires('0 12 * * MON', NOW, [
      '2026-12-07 12:00:00', '2026-12-14 12:00:00', '2026-12-21 12:00:00', '2026-12-28 12:00:00', '2027-01-04 12:00:00',
    ])
  })

  test('12 `15 14 1 * *` 每月 1 日 14:15（crontab.guru 经典例）', () => {
    fires('15 14 1 * *', NOW, [
      '2027-01-01 14:15:00', '2027-02-01 14:15:00', '2027-03-01 14:15:00', '2027-04-01 14:15:00', '2027-05-01 14:15:00',
    ])
  })

  test('13 `0 22 * * 1-5` 工作日 22:00（今日仍在窗口内）', () => {
    fires('0 22 * * 1-5', NOW, [
      '2026-12-02 22:00:00', '2026-12-03 22:00:00', '2026-12-04 22:00:00', '2026-12-07 22:00:00', '2026-12-08 22:00:00',
    ])
  })
})

describe('nextFires：Quartz（6/7 段、特殊字符）', () => {
  const Q = { mode: 'quartz' }

  test('14 `0 0 12 ? * MON-FRI`（验收；当天 12:00 未过则从今天起）', () => {
    fires('0 0 12 ? * MON-FRI', NOW, [
      '2026-12-02 12:00:00', '2026-12-03 12:00:00', '2026-12-04 12:00:00', '2026-12-07 12:00:00', '2026-12-08 12:00:00',
    ], Q)
  })

  test('15 `0 0 0 ? * 2` Quartz 编号 2=周一（编号陷阱）', () => {
    fires('0 0 0 ? * 2', NOW, [
      '2026-12-07 00:00:00', '2026-12-14 00:00:00', '2026-12-21 00:00:00', '2026-12-28 00:00:00', '2027-01-04 00:00:00',
    ], Q)
  })

  test('16 `0 0 0 L * ?` 每月最后一天（含 2 月 28 日）', () => {
    fires('0 0 0 L * ?', NOW, [
      '2026-12-31 00:00:00', '2027-01-31 00:00:00', '2027-02-28 00:00:00', '2027-03-31 00:00:00', '2027-04-30 00:00:00',
    ], Q)
  })

  test('17 `0 0 0 L-2 * ?` 最后一天前 2 天', () => {
    fires('0 0 0 L-2 * ?', NOW, [
      '2026-12-29 00:00:00', '2027-01-29 00:00:00', '2027-02-26 00:00:00', '2027-03-29 00:00:00', '2027-04-28 00:00:00',
    ], Q)
  })

  test('18 `0 0 0 LW * ?` 最后一个工作日（31=周日 → 前移周五）', () => {
    fires('0 0 0 LW * ?', NOW, [
      '2026-12-31 00:00:00', '2027-01-29 00:00:00', '2027-02-26 00:00:00', '2027-03-31 00:00:00', '2027-04-30 00:00:00',
    ], Q)
  })

  test('19 `0 0 0 1W * ?` 最接近 1 号的工作日（1 号周日 → 2 日；含 11 月样例）', () => {
    fires('0 0 0 1W * ?', at(2026, 11, 2, 12, 0), [
      '2026-12-01 00:00:00', '2027-01-01 00:00:00', '2027-02-01 00:00:00', '2027-03-01 00:00:00', '2027-04-01 00:00:00',
    ], Q)
  })

  test('20 `0 0 0 ? * 6L` 每月最后一个周五', () => {
    fires('0 0 0 ? * 6L', NOW, [
      '2026-12-25 00:00:00', '2027-01-29 00:00:00', '2027-02-26 00:00:00', '2027-03-26 00:00:00', '2027-04-30 00:00:00',
    ], Q)
  })

  test('21 `0 0 0 ? * 6#3` 每月第三个周五', () => {
    fires('0 0 0 ? * 6#3', NOW, [
      '2026-12-18 00:00:00', '2027-01-15 00:00:00', '2027-02-19 00:00:00', '2027-03-19 00:00:00', '2027-04-16 00:00:00',
    ], Q)
  })

  test('22 `0 0 0 1 1 ? 2028` 年字段限 2028（仅 1 次 + exhausted）', () => {
    const r = parseCron('0 0 0 1 1 ? 2028', Q)
    const out = nextFires(r, NOW.getTime(), { count: 5 })
    expect(out.items.map(iso)).toEqual(['2028-01-01 00:00:00'])
    expect(out.exhausted).toBe(true)
  })

  test('23 `30 0 0 * * ?` 秒字段 30 秒', () => {
    fires('30 0 0 * * ?', NOW, [
      '2026-12-03 00:00:30', '2026-12-04 00:00:30', '2026-12-05 00:00:30', '2026-12-06 00:00:30', '2026-12-07 00:00:30',
    ], Q)
  })

  test('24 Quartz AND 语义：`0 0 1 * SUN`（1 号且周日才触发；对拍 1 号为周日的月份序列）', () => {
    fires('0 0 1 * SUN', at(2026, 12, 2, 0, 0), [
      '2027-08-01 00:00:00', '2028-10-01 00:00:00', '2029-04-01 00:00:00', '2029-07-01 00:00:00', '2030-09-01 00:00:00',
    ], Q)
  })
})

describe('nextFires：边界行为', () => {
  test('now 恰在触发点：从下一秒起算', () => {
    const r = parseCron('0 9 * * *')
    const out = nextFires(r, at(2026, 12, 2, 9, 0, 0).getTime(), { count: 1 })
    expect(iso(out.items[0])).toBe('2026-12-03 09:00:00')
  })

  test('地平线内无触发 → exhausted 且 items 为空（2 月无 30 日）', () => {
    const r = parseCron('0 0 30 2 *')
    const out = nextFires(r, NOW.getTime(), { count: 1, horizonYears: 5 })
    expect(out.items).toHaveLength(0)
    expect(out.exhausted).toBe(true)
  })

  test('count 截取（只要下一次）', () => {
    const r = parseCron('*/15 * * * *')
    const out = nextFires(r, NOW.getTime(), { count: 1 })
    expect(out.items).toHaveLength(1)
    expect(iso(out.items[0])).toBe('2026-12-02 10:15:00')
    expect(out.exhausted).toBe(false)
  })
})

/* ---------- describeCron：中文描述（验收：「工作日 09:00」「每 15 分钟」） ---------- */

describe('describeCron：中文描述', () => {
  const d = (expr, opts) => describeCron(parseCron(expr, opts))

  test('验收原文两例', () => {
    expect(d('0 9 * * 1-5')).toBe('工作日 09:00')
    expect(d('*/15 * * * *')).toBe('每 15 分钟')
  })

  test('Quartz 验收例', () => {
    expect(d('0 0 12 ? * MON-FRI', { mode: 'quartz' })).toBe('工作日 12:00')
  })

  test('日列表 / 周日 / 周末 / 小时步进 / 每小时 / 每天整点', () => {
    expect(d('30 4 1,15 * *')).toBe('每月 1 日、15 日 04:30')
    expect(d('0 0 * * 0')).toBe('每周日 00:00')
    expect(d('0 9 * * 6,0')).toBe('周末 09:00')
    expect(d('0 */6 * * *')).toBe('每 6 小时')
    expect(d('0 * * * *')).toBe('每小时')
    expect(d('0 0 * * *')).toBe('每天 00:00')
  })

  test('Vixie OR / Quartz AND 组合描述', () => {
    expect(d('30 4 1,15 * 5')).toBe('每月 1 日、15 日或每周五 04:30')
    expect(d('0 0 1 * SUN', { mode: 'quartz' })).toBe('每月 1 日且每周日 00:00')
  })

  test('特殊字符描述', () => {
    expect(d('0 0 0 L * ?', { mode: 'quartz' })).toBe('每月最后一天 00:00')
    expect(d('0 0 0 ? * 6#3', { mode: 'quartz' })).toBe('每月第 3 个周五 00:00')
  })

  test('月份 / 年份组合', () => {
    expect(d('30 9 1 3 *')).toBe('每年 3 月 1 日 09:30')
    expect(d('0 0 1 1,6 *')).toBe('1 月、6 月的每月 1 日 00:00')
    expect(d('0 0 0 1 1 ? 2028', { mode: 'quartz' })).toBe('2028 年 每年 1 月 1 日 00:00')
  })

  test('别名描述', () => {
    expect(d('@daily')).toBe('每天 00:00')
    expect(d('@hourly')).toBe('每小时')
  })

  test('Quartz 秒字段单值 + 分/时通配：不得误标「每秒」（v1.2 审查 I-1）', () => {
    expect(d('30 * * * * ?', { mode: 'quartz' })).toBe('每小时第 30 秒')
    expect(d('0 * * * * ?', { mode: 'quartz' })).toBe('每小时')
    expect(d('*/30 0 0 * * ?', { mode: 'quartz' })).toBe('每 30 秒')
  })

  test('兜底枚举文案（多值分钟不写「X 分起」）（v1.2 审查 M-1）', () => {
    expect(d('0,30 9 * * *')).toBe('每天 09 点 00、30 分')
    expect(d('0 */6 * * 1-5')).toBe('工作日 每 6 小时')
  })

  test('解析失败透传空串（UI 由 error 分支负责）', () => {
    expect(describeCron({ ok: false, error: 'x' })).toBe('')
  })
})
