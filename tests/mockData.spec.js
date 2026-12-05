import { describe, expect, test } from 'vitest'
import { createRng, generateUnique } from '../src/utils/convert/mockData/rng.js'
import {
  genEmail, genNickname, genPersonName, genPhone, genUsername,
} from '../src/utils/convert/mockData/person.js'
import {
  genAddress, genIdCard, genSchool, regionPick, validateIdCard,
} from '../src/utils/convert/mockData/civic.js'
import { compressV6, genIpv4, genIpv6, v4SpecialClass } from '../src/utils/convert/mockData/network.js'
import { bankOf, genBankCard, genCompany, genPlate, luhnCheck, luhnCheckDigit } from '../src/utils/convert/mockData/commerce.js'
import { ageFromBirth, genProfile, genProfileForKeys, generateProfiles } from '../src/utils/convert/mockData/profile.js'
import { MUNICIPALITIES, PROVINCES } from '../src/utils/convert/mockData/data/regions.js'
import { PHONE_PREFIXES } from '../src/utils/convert/mockData/data/phones.js'
import { BANK_BINS } from '../src/utils/convert/mockData/data/banks.js'
import { PLATE_SERIAL_CHARS, PROVINCE_PLATES } from '../src/utils/convert/mockData/data/plates.js'
import {
  COMMUNITY_PREFIX, COMMUNITY_SUFFIX, COMPOUND_SURNAMES, COMPANY_FONTS,
  COMPANY_INDUSTRIES, EMAIL_DOMAINS, FEMALE_CHARS, MALE_CHARS, NICK_ADJ,
  NICK_NOUN, ORG_FORMS, ROADS, SURNAME_LIST, SURNAME_WEIGHT, WORDS,
  givenPinyinOf,
} from '../src/utils/convert/mockData/data/words.js'
import { MOCK_TYPES, generateMock } from '../src/utils/convert/mockData/index.js'
import {
  csvEscape, listToCsv, listToJson, listToText,
  profilesToCsv, profilesToJson, profilesToText,
} from '../src/utils/convert/mockData/exporters.js'

/** mulberry32 种子化字节源（可复现），参照 uuid.spec.js seqRandom 注入模式 */
function mulberry32Bytes(seed = 20261205) {
  let a = seed >>> 0
  return (len) => {
    const out = new Uint8Array(len)
    for (let i = 0; i < len; i++) {
      a |= 0
      a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      out[i] = ((t ^ (t >>> 14)) >>> 0) & 0xff
    }
    return out
  }
}
const rngOf = (seed) => createRng(mulberry32Bytes(seed))
/** 默认种子 rng（每个调用返回新实例，序列从头开始） */
const r = () => rngOf(20261205)

describe('rng 随机原语', () => {
  test('同种子序列完全可复现', () => {
    const a = rngOf(42)
    const b = rngOf(42)
    for (let i = 0; i < 20; i++) {
      expect(a.int(0, 9999)).toBe(b.int(0, 9999))
    }
  })

  test('int 区间含两端、min=max 恒定、非法区间报错', () => {
    const r = rngOf(1)
    const seen = new Set()
    for (let i = 0; i < 100; i++) {
      const v = r.int(3, 7)
      expect(v).toBeGreaterThanOrEqual(3)
      expect(v).toBeLessThanOrEqual(7)
      expect(Number.isInteger(v)).toBe(true)
      seen.add(v)
    }
    expect(seen.has(3) && seen.has(7)).toBe(true)
    expect(r.int(5, 5)).toBe(5)
    expect(() => r.int(7, 3)).toThrow()
    expect(() => r.int(1.5, NaN)).toThrow()
  })

  test('拒绝采样保险丝：注入源恒返回 0xff 时抛错而非死循环（hash.js M-2 先例）', () => {
    const evil = createRng(() => new Uint8Array(4).fill(0xff))
    expect(() => evil.int(0, 49)).toThrow(/随机源异常/)
  })

  test('pick 只返回成员；weighted 按权重导向；chance 边界', () => {
    const r = rngOf(7)
    const arr = ['a', 'b', 'c']
    for (let i = 0; i < 50; i++) expect(arr).toContain(r.pick(arr))
    // 权重 1 : 0 → 恒返回第一项
    const e = r.weighted([['x', 1], ['y', 0]])
    expect(e[0]).toBe('x')
    expect(r.chance(1)).toBe(true)
    expect(r.chance(0)).toBe(false)
  })

  test('weighted 拒绝小数/负数权重；1:3 比例近似 25/75', () => {
    const r = rngOf(5)
    expect(() => r.weighted([['x', 0.5], ['y', 1.5]])).toThrow(/非负整数/)
    expect(() => r.weighted([['x', -1], ['y', 2]])).toThrow(/非负整数/)
    let first = 0
    const n = 2000
    for (let i = 0; i < n; i++) {
      if (r.weighted([['a', 1], ['b', 3]])[0] === 'a') first++
    }
    expect(first).toBeGreaterThanOrEqual(400) // 期望 500，±2.6σ
    expect(first).toBeLessThanOrEqual(600)
  })

  test('int 区间超过 2^32 报「区间过大」而非归咎随机源', () => {
    const r = rngOf(3)
    expect(() => r.int(13000000000, 18999999999)).toThrow(/随机区间过大/)
  })
})

describe('generateUnique 批量去重', () => {
  test('count 收敛 1–100（floor）', () => {
    let calls = 0
    const gen = () => `x${calls++}`
    expect(generateUnique(0, gen, rngOf(1)).length).toBe(1)
    expect(generateUnique(-5, gen, rngOf(1)).length).toBe(1)
    expect(generateUnique(999, gen, rngOf(1)).length).toBe(100)
    expect(generateUnique('abc', gen, rngOf(1)).length).toBe(1)
  })

  test('正常生成无重复；enabled=false 时不去重（直通）', () => {
    let calls = 0
    const uniqueGen = () => `u${calls++}`
    const list = generateUnique(10, uniqueGen, rngOf(2))
    expect(new Set(list).size).toBe(10)
    const constGen = () => 'same'
    const dup = generateUnique(3, constGen, rngOf(2))
    expect(dup).toEqual(['same', 'same', 'same']) // 重抽 10 次仍重复则保留
    expect(generateUnique(3, constGen, rngOf(2), false).length).toBe(3)
  })

  test('generateUnique 开关：小空间下去重行为可区分', () => {
    const gen = (rng) => (rng.chance(0.5) ? 'a' : 'b')
    const on = generateUnique(20, gen, rngOf(77), true)
    expect(new Set(on).size).toBe(2) // 重抽强制穷尽二值空间
    const off = generateUnique(20, gen, rngOf(77), false)
    expect(off.length).toBe(20)
    expect(new Set(off).size).toBeLessThan(20) // 20 抽 2 空间必有重复（鸽笼，种子无关）
  })
})

describe('区划码表 regions', () => {
  test('31 个省级、不含港澳台、直辖市集合正确', () => {
    expect(PROVINCES.length).toBe(31)
    const codes = PROVINCES.map((p) => p.code)
    expect(new Set(codes).size).toBe(31)
    for (const p of PROVINCES) {
      expect(p.code).toMatch(/^\d{2}$/)
      expect(p.name.endsWith('省') || p.name.endsWith('市') || p.name.endsWith('自治区')).toBe(true)
      expect(p.cities.length).toBeGreaterThanOrEqual(1)
    }
    expect([...MUNICIPALITIES].sort()).toEqual(['11', '12', '31', '50'])
  })

  test('市/区码结构合法且全区划码全局唯一', () => {
    const seen = new Set()
    for (const prov of PROVINCES) {
      for (const city of prov.cities) {
        expect(city.code).toBe(prov.code + city.code.slice(2))
        expect(city.name.endsWith('市')).toBe(true)
        expect(city.areas.length).toBeGreaterThanOrEqual(1)
        for (const [code, name] of city.areas) {
          expect(code).toMatch(new RegExp(`^${city.code}\\d{2}$`))
          expect(name.length).toBeGreaterThanOrEqual(2)
          expect(seen.has(code)).toBe(false)
          seen.add(code)
        }
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(200)
  })
})

describe('号段 / BIN / 车牌数据表', () => {
  test('手机号段：50 个真实前缀，全部 1[3-9] 开头且唯一', () => {
    expect(PHONE_PREFIXES.length).toBe(50)
    expect(new Set(PHONE_PREFIXES).size).toBe(50)
    PHONE_PREFIXES.forEach((p) => expect(p).toMatch(/^1[3-9]\d$/))
  })

  test('BIN 表：6 位唯一前缀、长度 16/19', () => {
    expect(BANK_BINS.length).toBeGreaterThanOrEqual(7)
    const bins = BANK_BINS.map((b) => b[0])
    expect(new Set(bins).size).toBe(bins.length)
    BANK_BINS.forEach(([bin, bank, len]) => {
      expect(bin).toMatch(/^\d{6}$/)
      expect(bank.length).toBeGreaterThanOrEqual(2)
      expect([16, 19]).toContain(len)
    })
  })

  test('车牌：31 省简称、机关字母不含 I/O、序号字符集不含 I/O', () => {
    expect(PROVINCE_PLATES.length).toBe(31)
    const abbrs = PROVINCE_PLATES.map((p) => p[0])
    expect(new Set(abbrs).size).toBe(31)
    for (const [, letters] of PROVINCE_PLATES) {
      expect(letters).toMatch(/^[A-HJ-NP-Z]{3,8}$/)
    }
    expect(PLATE_SERIAL_CHARS).not.toContain('I')
    expect(PLATE_SERIAL_CHARS).not.toContain('O')
    expect(PLATE_SERIAL_CHARS.length).toBe(34)
  })
})

describe('词池 words', () => {
  test('姓氏表：100 项 [字, 拼音]，权重分层 10/6/3/1', () => {
    expect(SURNAME_LIST.length).toBe(100)
    const chars = SURNAME_LIST.map((s) => s[0])
    expect(new Set(chars).size).toBe(100)
    SURNAME_LIST.forEach(([c, py]) => {
      expect(c).toMatch(/^[\u4e00-\u9fa5]{1}$/)
      expect(py).toMatch(/^[a-z]+$/)
    })
    expect(SURNAME_WEIGHT(0)).toBe(10)
    expect(SURNAME_WEIGHT(9)).toBe(10)
    expect(SURNAME_WEIGHT(10)).toBe(6)
    expect(SURNAME_WEIGHT(29)).toBe(6)
    expect(SURNAME_WEIGHT(30)).toBe(3)
    expect(SURNAME_WEIGHT(59)).toBe(3)
    expect(SURNAME_WEIGHT(60)).toBe(1)
    expect(SURNAME_WEIGHT(99)).toBe(1)
    expect(COMPOUND_SURNAMES.length).toBeGreaterThanOrEqual(5)
    COMPOUND_SURNAMES.forEach(([c, py]) => expect(c.length).toBe(2))
  })

  test('名字池：男女分池 ≥80，全部带拼音，互不重复', () => {
    expect(MALE_CHARS.length).toBeGreaterThanOrEqual(80)
    expect(FEMALE_CHARS.length).toBeGreaterThanOrEqual(80)
    const all = [...MALE_CHARS, ...FEMALE_CHARS].map((c) => c[0])
    expect(new Set(all).size).toBe(all.length)
    for (const [c, py] of [...MALE_CHARS, ...FEMALE_CHARS]) {
      expect(givenPinyinOf(c)).toBe(py)
    }
    expect(givenPinyinOf('乸')).toBe('')
  })

  test('英文词 / 域名 / 昵称 / 路名 / 小区词池规模', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(80)
    WORDS.forEach((w) => expect(w).toMatch(/^[a-z]+$/))
    expect(EMAIL_DOMAINS.length).toBeGreaterThanOrEqual(12)
    EMAIL_DOMAINS.forEach((d) => expect(d).toMatch(/^[\w.]+$/))
    expect(NICK_ADJ.length).toBeGreaterThanOrEqual(20)
    expect(NICK_NOUN.length).toBeGreaterThanOrEqual(20)
    expect(ROADS.length).toBeGreaterThanOrEqual(40)
    expect(COMMUNITY_PREFIX.length).toBeGreaterThanOrEqual(24)
    expect(COMMUNITY_SUFFIX.length).toBeGreaterThanOrEqual(10)
  })

  test('公司字号 / 行业 / 组织形式权重', () => {
    expect(COMPANY_FONTS.length).toBeGreaterThanOrEqual(48)
    expect(COMPANY_INDUSTRIES.length).toBeGreaterThanOrEqual(30)
    const total = ORG_FORMS.reduce((s, [, w]) => s + w, 0)
    expect(total).toBe(100)
    ORG_FORMS.forEach(([label, w]) => expect(label.endsWith('公司')).toBe(true))
  })
})

describe('person 生成器', () => {
  test('手机号：命中内置号段表、11 位、批内 50 条去重', () => {
    const list = generateUnique(50, (rng) => genPhone(rng), r())
    expect(list.length).toBe(50)
    expect(new Set(list).size).toBe(50)
    list.forEach((p) => {
      expect(p).toMatch(/^1\d{10}$/)
      expect(PHONE_PREFIXES).toContain(p.slice(0, 3))
    })
  })

  test('人名：性别池正确、拼音自洽、复姓低频、2–4 字', () => {
    const male = genPersonName(r(), { gender: 'male' })
    const female = genPersonName(r(), { gender: 'female' })
    expect(male.gender).toBe('male')
    expect(female.gender).toBe('female')
    const maleSet = new Set(MALE_CHARS.map((c) => c[0]))
    for (const ch of male.given) expect(maleSet.has(ch)).toBe(true)
    const femaleSet = new Set(FEMALE_CHARS.map((c) => c[0]))
    for (const ch of female.given) expect(femaleSet.has(ch)).toBe(true)
    // 拼音与返回字段一致
    expect(male.surnamePinyin).toMatch(/^[a-z]+$/)
    expect(male.givenPinyin).toMatch(/^[a-z]*$/)
    expect(male.text.length).toBeGreaterThanOrEqual(2)
    expect(male.text.length).toBeLessThanOrEqual(4)
    // 大批量无崩溃且字段齐全（循环外实例化一次，复用序列保证分支覆盖）
    const rng = r()
    for (let i = 0; i < 200; i++) {
      const p = genPersonName(rng)
      expect(['male', 'female']).toContain(p.gender)
      expect(p.text.startsWith(p.surname)).toBe(true)
    }
  })

  test('用户名/昵称/邮箱：拼音模板纯小写字母数字、域名为池内、可绑定指定人名拼音', () => {
    const p = genPersonName(r(), { gender: 'female' })
    const rngU = r()
    for (let i = 0; i < 30; i++) {
      const u = genUsername(rngU)
      expect(u.length).toBeGreaterThanOrEqual(2)
    }
    const bound = genUsername(r(), { person: p, pinyinOnly: true })
    expect(bound).toMatch(/^[a-z0-9]+$/) // pinyinOnly 强制模板 ①，恒为纯拼音+数字
    expect(bound.startsWith(p.surnamePinyin + p.givenPinyin)).toBe(true)
    const nick = genNickname(r())
    expect(nick).toMatch(/^(小.{1,3}|.{1,4}的.{1,3})$/)
    const mail = genEmail(r(), { person: p, pinyinLocal: true })
    const [local, domain] = mail.split('@')
    expect(EMAIL_DOMAINS).toContain(domain)
    expect(local).toMatch(/^[a-z0-9.]+$/)
    expect(local.includes(p.surnamePinyin)).toBe(true)
  })

  test('可复现：同种子同输出', () => {
    const a = genPhone(rngOf(9))
    const b = genPhone(rngOf(9))
    expect(a).toBe(b)
  })
})

describe('civic 生成器', () => {
  test('身份证校验器：GB 11643 MOD 11-2 官方向量与人工复算向量', () => {
    expect(validateIdCard('11010519491231002X')).toBe(true) // 官方样例
    expect(validateIdCard('110101199001010015')).toBe(true) // 人工复算：校验位 5
    expect(validateIdCard('110105194912310021')).toBe(false) // 篡改校验位
    expect(validateIdCard('1101051949123100')).toBe(false) // 位数不足
    expect(validateIdCard('')).toBe(false)
  })

  test('身份证生成：批量 100 全部过校验；省份筛选；性别奇偶；生日段一致', () => {
    const list = generateUnique(100, (rng) => genIdCard(rng), r())
    list.forEach((id) => {
      expect(id).toMatch(/^\d{17}[\dX]$/)
      expect(validateIdCard(id)).toBe(true)
    })
    expect(new Set(list).size).toBeGreaterThanOrEqual(99) // 重抽后至多 1 例保留重复
    for (let i = 0; i < 50; i++) {
      expect(genIdCard(r(), { province: '44' }).startsWith('440')).toBe(true)
    }
    const male = genIdCard(r(), { gender: 'male' })
    const female = genIdCard(r(), { gender: 'female' })
    expect(Number(male[16]) % 2).toBe(1)
    expect(Number(female[16]) % 2).toBe(0)
    const fixed = genIdCard(r(), { birth: '1990-01-01' })
    expect(fixed.slice(6, 14)).toBe('19900101')
    expect(() => genIdCard(r(), { province: '99' })).toThrow(/省份代码/)
  })

  test('地址：以区划表省级名开头、含路名/栋单元室；直辖市不重复市名', () => {
    for (let i = 0; i < 100; i++) {
      const a = genAddress(r())
      expect(PROVINCES.some((p) => a.startsWith(p.name))).toBe(true)
      expect(a).toMatch(/\d+号.+\d+栋\d+单元\d+室$/)
    }
    // 指定直辖市区域 → 不得出现「北京市北京市」
    const region = regionPick(r(), '11')
    const a = genAddress(r(), region)
    expect(a.startsWith('北京市')).toBe(true)
    expect(a.includes('北京市北京市')).toBe(false)
  })

  test('学校：模板覆盖五类，且含区名或市名', () => {
    for (let i = 0; i < 100; i++) {
      const s = genSchool(r())
      expect(s.length).toBeGreaterThanOrEqual(6)
      expect(s).toMatch(/幼儿园|小学|中学|大学|学院/)
    }
  })
})

describe('network 生成器', () => {
  test('v4SpecialClass 边界逐一对拍', () => {
    const cases = [
      ['0.0.0.0', 'reserved'], ['10.0.0.0', 'private'], ['10.255.255.255', 'private'],
      ['11.0.0.0', 'public'], ['100.63.255.255', 'public'], ['100.64.0.0', 'reserved'],
      ['100.127.255.255', 'reserved'], ['100.128.0.0', 'public'], ['127.0.0.1', 'reserved'],
      ['169.254.1.1', 'reserved'], ['169.255.0.0', 'public'], ['172.15.255.255', 'public'],
      ['172.16.0.0', 'private'], ['172.31.255.255', 'private'], ['172.32.0.0', 'public'],
      ['192.0.0.5', 'reserved'], ['192.0.2.5', 'reserved'], ['192.88.99.1', 'reserved'],
      ['192.167.255.255', 'public'], ['192.168.0.0', 'private'], ['192.169.0.0', 'public'],
      ['198.18.0.0', 'reserved'], ['198.19.255.255', 'reserved'], ['198.20.0.0', 'public'],
      ['198.51.100.7', 'reserved'], ['203.0.113.9', 'reserved'], ['223.255.255.255', 'public'],
      ['224.0.0.1', 'reserved'], ['239.255.255.255', 'reserved'], ['240.0.0.0', 'reserved'],
      ['8.8.8.8', 'public'],
    ]
    for (const [ip, expectClass] of cases) {
      const o = ip.split('.').map(Number)
      expect(v4SpecialClass(o)).toBe(expectClass)
    }
  })

  test('IPv4 公网模式：100 条全 public 且格式合法；含私网模式：无 reserved', () => {
    const V4RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
    const pubs = generateUnique(100, (rng) => genIpv4(rng), r())
    pubs.forEach((ip) => {
      const m = ip.match(V4RE)
      expect(m).toBeTruthy()
      const octets = m.slice(1, 5).map(Number)
      octets.forEach((x) => expect(x).toBeLessThanOrEqual(255))
      expect(v4SpecialClass(octets)).toBe('public')
    })
    // 循环外实例化一次，复用序列保证边际覆盖（Task 5 审查修复先例）
    const rng = r()
    for (let i = 0; i < 100; i++) {
      const m = genIpv4(rng, { includePrivate: true }).match(V4RE)
      expect(v4SpecialClass(m.slice(1, 5).map(Number))).not.toBe('reserved')
    }
  })

  test('IPv6 RFC 5952 压缩：官方形态 / 全零 / 环回 / 无零 / 并列取最左', () => {
    expect(compressV6('0000:0000:0000:0000:0000:0000:0000:0001')).toBe('::1')
    expect(compressV6('0000:0000:0000:0000:0000:0000:0000:0000')).toBe('::')
    expect(compressV6('2001:0db8:0000:0000:0000:0000:0000:0000')).toBe('2001:db8::')
    expect(compressV6('0001:0002:0003:0004:0005:0006:0007:0008')).toBe('1:2:3:4:5:6:7:8')
    // 期望值修正：RFC 5952 §4.2.3 规定并列零段取最左（任务稿原写 '1:0:0:1::2:3' 为最右，违背 RFC 与「并列取最左」规则，Python ipaddress 同证）
    expect(compressV6('0001:0000:0000:0001:0000:0000:0002:0003')).toBe('1::1:0:0:2:3')
    expect(compressV6('0001:0000:0001:0000:0000:0002:0003:0004')).toBe('1:0:1::2:3:4') // 长段胜短段（4万条金标差分同款对抗样本）
    expect(compressV6('2001:0DB8:0000:0000:0000:0000:0000:0001')).toBe('2001:db8::1') // 大写输入 → 输出恒小写（钉死 Fix 3 的 toLowerCase 契约）
  })

  test('IPv6 生成：full 8 组合法、compact 与 compressV6 一致、批内去重', () => {
    const FULL_RE = /^([0-9a-f]{4}:){7}[0-9a-f]{4}$/
    const list = generateUnique(50, (rng) => genIpv6(rng).compact, r())
    expect(new Set(list).size).toBeGreaterThanOrEqual(49)
    // 循环外实例化一次，复用序列保证边际覆盖（Task 5 审查修复先例）
    const rng = r()
    for (let i = 0; i < 100; i++) {
      const { full, compact } = genIpv6(rng)
      expect(full).toMatch(FULL_RE)
      expect(compact).not.toMatch(/(?:^|:):(?:.*:){2,}/) // :: 至多一段
      expect(compressV6(full)).toBe(compact)
      expect(compact).toBe(compact.toLowerCase())
    }
  })

  test('genIpv4 stub rng：includePrivate 语义与保险丝', () => {
    // ① 恒吐 CGNAT 保留段（100.64.x.x）→ 512 次保险丝耗尽抛错
    const cgnatStub = { int: (min, max) => (max === 223 ? 100 : 64) }
    expect(() => genIpv4(cgnatStub)).toThrow(/IPv4 生成重试超限/)

    // ② 序列 stub：先吐私网 10.0.0.1 再吐公网 8.8.8.8
    const seq = [10, 0, 0, 1, 8, 8, 8, 8]
    let i = 0
    const seqStub = { int: () => seq[i++] }
    expect(genIpv4(seqStub, { includePrivate: true })).toBe('10.0.0.1') // 私网被放行
    expect(genIpv4(seqStub)).toBe('8.8.8.8') // 私网被拒 → 重试消费序列后半段
  })
})

describe('commerce 生成器', () => {
  test('Luhn：行业向量正反例 + 校验位生成', () => {
    expect(luhnCheck('79927398713')).toBe(true)
    expect(luhnCheck('79927398714')).toBe(false)
    expect(luhnCheck('4532015112830366')).toBe(true)
    expect(luhnCheckDigit('7992739871')).toBe('3')
    expect(luhnCheck('')).toBe(false)
    expect(luhnCheck('12a3')).toBe(false)
  })

  test('银行卡：批量 100 全过 Luhn、BIN 命中表、长度匹配', () => {
    const list = generateUnique(100, (rng) => genBankCard(rng), r())
    list.forEach((card) => {
      expect(luhnCheck(card)).toBe(true)
      const hit = BANK_BINS.find(([bin]) => card.startsWith(bin))
      expect(hit).toBeTruthy()
      expect(card.length).toBe(hit[2])
    })
  })

  test('bankOf：BIN 前缀命中银行名；未命中/空串/undefined 返回空串', () => {
    const card = genBankCard(r())
    const hit = BANK_BINS.find(([bin]) => card.startsWith(bin))
    expect(bankOf(card)).toBe(hit[1])
    expect(bankOf('1234567890')).toBe('')
    expect(bankOf('')).toBe('')
    expect(bankOf(undefined)).toBe('')
  })

  test('车牌：格式合法、序号无 I/O、新能源 D/F + 6 位、批内去重', () => {
    const abbrs = PROVINCE_PLATES.map((p) => p[0])
    const charset = new Set(PLATE_SERIAL_CHARS.split(''))
    const orgs = new Set(PROVINCE_PLATES.flatMap(([, s]) => s.split('')))
    const normals = generateUnique(50, (rng) => genPlate(rng), r())
    normals.forEach((p) => {
      expect(abbrs).toContain(p[0])
      expect(orgs.has(p[1])).toBe(true)
      expect(p.length).toBe(7)
      for (const ch of p.slice(2)) expect(charset.has(ch)).toBe(true)
    })
    // 循环外实例化一次，复用序列保证分支覆盖（Task 5/7 审查裁定先例）
    const rngN = r()
    for (let i = 0; i < 50; i++) {
      const p = genPlate(rngN, { newEnergy: true })
      expect(p.length).toBe(8)
      expect(['D', 'F']).toContain(p[2])
    }
    const nev = generateUnique(30, (rng) => genPlate(rng, { newEnergy: true }), r())
    expect(new Set(nev).size).toBeGreaterThanOrEqual(29)
  })

  test('公司：市名开头 + 字号 + 行业 + 组织形式结尾', () => {
    const orgs = ORG_FORMS.map(([o]) => o)
    for (let i = 0; i < 100; i++) {
      const c = genCompany(r())
      expect(orgs.some((o) => c.endsWith(o))).toBe(true)
      expect(c.length).toBeGreaterThanOrEqual(8)
    }
  })
})

describe('profile 档案组合', () => {
  test('ageFromBirth：生日前后边界', () => {
    const now = new Date(2026, 11, 5) // 2026-12-05
    expect(ageFromBirth('1990-01-01', now)).toBe(36)
    expect(ageFromBirth('1990-12-31', now)).toBe(35) // 生日未到
    expect(ageFromBirth('2005-12-05', now)).toBe(21)
  })

  test('单条档案：字段齐全且自洽（生日/性别/拼音/Luhn）', () => {
    const now = new Date(2026, 11, 5)
    for (let i = 0; i < 30; i++) {
      const p = genProfile(rngOf(100 + i), { now })
      expect(Object.keys(p).sort()).toEqual(
        ['address', 'age', 'bankCard', 'birth', 'company', 'email', 'gender', 'idCard', 'name', 'phone', 'username'].sort(),
      )
      expect(['male', 'female']).toContain(p.gender)
      // 身份证生日段 = 档案生日；顺序码奇偶 = 性别；校验位通过
      expect(p.idCard.slice(6, 14)).toBe(p.birth.replaceAll('-', ''))
      expect(Number(p.idCard[16]) % 2).toBe(p.gender === 'male' ? 1 : 0)
      expect(validateIdCard(p.idCard)).toBe(true)
      // 年龄自洽
      expect(p.age).toBe(ageFromBirth(p.birth, now))
      // 邮箱含 @；用户名 pinyinOnly 恒纯拼音数字
      expect(p.email.includes('@')).toBe(true)
      expect(/^[a-z0-9]+$/.test(p.username)).toBe(true)
      // 银行卡 Luhn
      expect(luhnCheck(p.bankCard)).toBe(true)
    }
  })

  test('档案住址省 = 身份证省（区划表反查对拍；直辖市地址以市名开头且不重复）', () => {
    for (let i = 0; i < 30; i++) {
      const p = genProfile(rngOf(200 + i))
      const hit = PROVINCES.find((x) => x.code === p.idCard.slice(0, 2))
      expect(hit).toBeTruthy()
      expect(p.address.startsWith(hit.name)).toBe(true)
      if (MUNICIPALITIES.has(hit.code)) {
        expect(p.address.includes(hit.name + hit.name)).toBe(false)
      }
    }
  })

  test('批量 50 条：逐条自洽 + 身份证唯一（去重生效）+ JSON 序列化往返', () => {
    const list = generateProfiles(50, { rng: rngOf(7) })
    expect(list.length).toBe(50)
    const ids = list.map((p) => p.idCard)
    expect(new Set(ids).size).toBe(50)
    list.forEach((p) => expect(validateIdCard(p.idCard)).toBe(true))
    const back = JSON.parse(JSON.stringify(list))
    expect(back).toEqual(list)
  })
})

describe('mockData 入口', () => {
  test('注册表：12 项类型 id 唯一（spec 11 类口径，IP 拆 v4/v6）', () => {
    expect(MOCK_TYPES.map((t) => t.id)).toEqual([
      'phone', 'name', 'username', 'email', 'idcard', 'address',
      'school', 'company', 'ipv4', 'ipv6', 'bankcard', 'plate',
    ])
    expect(new Set(MOCK_TYPES.map((t) => t.id)).size).toBe(12)
  })

  test('generateMock：全类型批量返回字符串数组；越界收敛；未知类型报错', () => {
    for (const t of MOCK_TYPES) {
      const list = generateMock(t.id, 5, { rng: rngOf(3) })
      expect(list.length).toBe(5)
      list.forEach((s) => expect(typeof s).toBe('string'))
    }
    expect(generateMock('phone', 0).length).toBe(1)
    expect(generateMock('phone', 1000).length).toBe(100)
    expect(() => generateMock('nope', 1)).toThrow(/未知假数据类型/)
  })

  test('全类型固定种子可复现（spec §10 可测性验收）', () => {
    for (const t of MOCK_TYPES) {
      const a = generateMock(t.id, 10, { rng: rngOf(31) })
      const b = generateMock(t.id, 10, { rng: rngOf(31) })
      expect(a).toEqual(b)
    }
  })
})

describe('mockData W12 补强', () => {
  test('exporters：行文本 / JSON / CSV 三格式（类型与档案两形态）', () => {
    expect(listToText(['a', 'b'])).toBe('a\nb')
    expect(listToText([])).toBe('')
    expect(listToJson(['a', 'b'])).toBe('[\n  "a",\n  "b"\n]')
    expect(csvEscape('plain')).toBe('plain')
    expect(csvEscape('a,b')).toBe('"a,b"')
    expect(csvEscape('a"b')).toBe('"a""b"')
    expect(csvEscape('第一行\n第二行')).toBe('"第一行\n第二行"')
    expect(listToCsv(['x', 'y,z'])).toBe('value\nx\n"y,z"')
    const p = {
      name: '王伟', gender: 'male', birth: '1990-01-01', age: 36, phone: '13512345678',
      email: 'wang.wei@163.com', username: 'wangwei1', idCard: '110101199001010015',
      address: '北京市朝阳区人民路1号阳光花园1栋1单元101室', company: '北京市华宇科技有限公司',
      bankCard: '6222021234567890123',
    }
    expect(profilesToText([p])).toBe(
      'name: 王伟\ngender: male\nbirth: 1990-01-01\nage: 36\nphone: 13512345678\nemail: wang.wei@163.com\nusername: wangwei1\nidCard: 110101199001010015\naddress: 北京市朝阳区人民路1号阳光花园1栋1单元101室\ncompany: 北京市华宇科技有限公司\nbankCard: 6222021234567890123',
    )
    const csv = profilesToCsv([p])
    expect(csv.split('\n')[0]).toBe(
      'name,gender,birth,age,phone,email,username,idCard,address,company,bankCard',
    )
    expect(csv.includes('王伟')).toBe(true)
    expect(profilesToJson([p])).toBe(JSON.stringify([p], null, 2))
  })

  test('genCompany 组织形式加权分布（70/12/10/8，消歧后钉死口径）', () => {
    let ltd = 0
    const n = 600
    for (let i = 0; i < n; i++) {
      const c = genCompany(rngOf(50 + i))
      // 口径修正：精确归类「有限公司」。任务稿裸 endsWith('有限公司') 语义失真——
      // '股份有限公司'/'集团有限公司' 以「有限公司」结尾（被误计入 70% 桶，实测 533/600），
      // '有限责任公司' 以「责任公司」结尾（不计入）。排除其余三种后才是权重 70 的纯口径。
      if (!['股份有限公司', '有限责任公司', '集团有限公司'].some((o) => c.endsWith(o))) ltd++
    }
    expect(ltd).toBeGreaterThanOrEqual(380) // 期望 420（70%），±3σ
    expect(ltd).toBeLessThanOrEqual(460)
  })

  test('generateMock opts 透传契约（W11 终审盲区钉死）', () => {
    const ids = generateMock('idcard', 5, { rng: rngOf(9), province: '44' })
    ids.forEach((id) => expect(id.startsWith('440')).toBe(true))
    const plates = generateMock('plate', 5, { rng: rngOf(10), newEnergy: true })
    plates.forEach((p) => expect(p.length).toBe(8))
    const priv = generateMock('ipv4', 20, { rng: rngOf(11), includePrivate: true })
    priv.forEach((ip) => expect(v4SpecialClass(ip.split('.').map(Number))).not.toBe('reserved'))
    const off = generateMock('phone', 100, { rng: rngOf(12), unique: false })
    expect(off.length).toBe(100)
  })

  test('PROFILE_KEYS 护栏：genProfile 返回键与导出 CSV 表头逐键一致（漂移即响亮失败）', () => {
    const p = genProfileForKeys(rngOf(21))
    expect(Object.keys(p)).toEqual([
      'name', 'gender', 'birth', 'age', 'phone', 'email',
      'username', 'idCard', 'address', 'company', 'bankCard',
    ])
  })
})
