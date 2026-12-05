/**
 * 假数据生成 · 区划三类：身份证号 / 小区地址 / 学校名称（R3.1）
 * 身份证：GB 11643-1999（ISO 7064 MOD 11-2 校验码）；出生 1970–2005；
 * 顺序码 1–999（女性下限 000，GB 11643 允许）（奇=男、偶=女）。地址/学校由区划表驱动（直辖市跳过市名一级）。
 */
import { MUNICIPALITIES, PROVINCES } from './data/regions.js'
import { COMMUNITY_PREFIX, COMMUNITY_SUFFIX, COMPANY_FONTS, ROADS } from './data/words.js'

const CHECK_MAP = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2']
const WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]

/** 17 位数字体 → 校验码（MOD 11-2） */
export function idChecksum(body) {
  const s = String(body ?? '')
  if (!/^\d{17}$/.test(s)) return ''
  let sum = 0
  for (let i = 0; i < 17; i++) sum += Number(s[i]) * WEIGHTS[i]
  return CHECK_MAP[sum % 11]
}

/** 校验身份证号（容错小写 x、首尾空白）；格式或校验位不合法返回 false */
export function validateIdCard(id) {
  const t = String(id ?? '').trim().toUpperCase()
  if (!/^\d{17}[\dX]$/.test(t)) return false
  return idChecksum(t.slice(0, 17)) === t[17]
}

const pad2 = (n) => String(n).padStart(2, '0')
const daysInMonth = (y, m) => new Date(y, m, 0).getDate()

/** 随机出生日期（1970–2005）→ 'YYYY-MM-DD' */
export function randomBirth(rng) {
  const y = rng.int(1970, 2005)
  const m = rng.int(1, 12)
  const d = rng.int(1, daysInMonth(y, m))
  return `${y}-${pad2(m)}-${pad2(d)}`
}

/**
 * 抽取区划（省 → 市 → 区县）。
 * @returns {{ prov, city, area }} 数据表活引用，调用方只读勿改写；area 为 [code, name]
 */
export function regionPick(rng, province) {
  const prov = province ? PROVINCES.find((p) => p.code === province) : rng.pick(PROVINCES)
  if (!prov) throw new Error(`省份代码不存在：${province}`)
  const city = rng.pick(prov.cities)
  const area = rng.pick(city.areas)
  return { prov, city, area }
}

/**
 * 生成身份证号。
 * @param {{ province?: string, gender?: 'male'|'female', birth?: string }} [opts]
 *        province: 2 位省级代码；birth: 'YYYY-MM-DD'（档案自洽用）；birth 仅接受 randomBirth 产物格式，畸形输入静默产出垃圾号（内部调用方恒合法）
 */
export function genIdCard(rng, { province, gender, birth } = {}) {
  const { area } = regionPick(rng, province)
  const g = gender === 'male' || gender === 'female' ? gender : rng.chance(0.5) ? 'male' : 'female'
  const ymd = (birth ?? randomBirth(rng)).replaceAll('-', '')
  const seq = rng.int(0, 499) * 2 + (g === 'male' ? 1 : 0) // 1–999，奇偶=性别
  const body = `${area[0]}${ymd}${String(seq).padStart(3, '0')}`
  return body + idChecksum(body)
}

/**
 * 小区地址：{省}{市?}{区}{路名}{N号}{小区名}{N栋N单元N室}；直辖市跳过市名。
 * @param {{ prov?, city?, area? }} [region] 指定区划（档案模式同省用）
 */
export function genAddress(rng, region = null) {
  const { prov, city, area } = region ?? regionPick(rng)
  const municipal = MUNICIPALITIES.has(prov.code)
  const community = `${rng.pick(COMMUNITY_PREFIX)}${rng.pick(COMMUNITY_SUFFIX)}`
  const room = rng.int(1, 26) * 100 + rng.int(1, 4)
  return (
    `${prov.name}${municipal ? '' : city.name}${area[1]}` +
    `${rng.pick(ROADS)}${rng.int(1, 200)}号${community}` +
    `${rng.int(1, 32)}栋${rng.int(1, 6)}单元${room}室`
  )
}

const SCHOOL_TYPE_W = [
  ['幼儿园', 15], ['小学', 30], ['中学', 30], ['大学', 15], ['职业学院', 10],
]

/** 学校名称：五类模板（幼儿园/小学/中学用区名，大学/职院用市名+字号） */
export function genSchool(rng) {
  const { city, area } = regionPick(rng)
  const [type] = rng.weighted(SCHOOL_TYPE_W)
  switch (type) {
    case '幼儿园':
      return `${area[1]}第${rng.int(1, 12)}幼儿园`
    case '小学': {
      const r = rng.int(1, 10)
      if (r <= 5) return `${area[1]}第${rng.int(1, 18)}小学`
      if (r <= 8) return `${area[1]}实验小学`
      return `${area[1]}${rng.pick(COMMUNITY_PREFIX)}小学`
    }
    case '中学': {
      const r = rng.int(1, 10)
      if (r <= 5) return `${area[1]}第${rng.int(1, 20)}中学`
      if (r <= 8) return `${area[1]}实验中学`
      return `${area[1]}高级中学`
    }
    case '大学':
      return rng.chance(0.7)
        ? `${city.name}${rng.pick(COMPANY_FONTS)}大学`
        : `${city.name}${rng.pick(COMPANY_FONTS)}学院`
    default:
      return `${city.name}${rng.pick(COMPANY_FONTS)}职业技术学院`
  }
}
