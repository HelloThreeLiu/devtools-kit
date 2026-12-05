/**
 * 假数据生成 · 人员四类：手机号 / 人名 / 用户名昵称 / 邮箱（R3.1）
 * 全部纯函数；rng 由 createRng 创建（可注入种子源，参照 uuid.js 注入约定）。
 */
import { PHONE_PREFIXES } from './data/phones.js'
import {
  COMPOUND_SURNAMES, EMAIL_DOMAINS, FEMALE_CHARS, MALE_CHARS, NICK_ADJ,
  NICK_NOUN, SURNAME_LIST, SURNAME_WEIGHT, WORDS,
} from './data/words.js'

/** 姓氏加权表：[[字, 拼音, 权重], ...]（按真实频次分档） */
const SURNAMES_W = SURNAME_LIST.map((entry, i) => [...entry, SURNAME_WEIGHT(i)])

/**
 * 生成中文人名（含拼音与性别）。
 * @param {object} rng createRng 实例
 * @param {{ gender?: 'male'|'female' }} [opts]
 * @returns {{ text, surname, surnamePinyin, given, givenPinyin, gender }}
 */
export function genPersonName(rng, { gender } = {}) {
  const g = gender === 'male' || gender === 'female' ? gender : rng.chance(0.5) ? 'male' : 'female'
  const useCompound = rng.chance(0.02)
  const [surname, surnamePinyin] = useCompound
    ? rng.pick(COMPOUND_SURNAMES)
    : rng.weighted(SURNAMES_W, (e) => e[2]) // 加权表为 [字, 拼音, 权重]，默认 weightOf 取 e[1]（拼音）会误判
  const pool = g === 'male' ? MALE_CHARS : FEMALE_CHARS
  const [c1, p1] = rng.pick(pool)
  const double = rng.chance(0.7)
  const [c2, p2] = double ? rng.pick(pool) : ['', '']
  return {
    text: surname + c1 + c2,
    surname,
    surnamePinyin,
    given: c1 + c2,
    givenPinyin: p1 + p2,
    gender: g,
  }
}

/** 手机号：真实号段前缀 + 8 位随机（padStart 保零） */
export function genPhone(rng) {
  return `${rng.pick(PHONE_PREFIXES)}${String(rng.int(0, 99999999)).padStart(8, '0')}`
}

/**
 * 用户名。默认四模板：①姓名拼音+数字 ②英文词组合 ③昵称中文 ④缩写+数字。
 * pinyinOnly: true 时强制模板 ①（档案模式自洽用）。
 */
export function genUsername(rng, { person, pinyinOnly = false } = {}) {
  const p = person ?? genPersonName(rng)
  if (pinyinOnly) return `${p.surnamePinyin}${p.givenPinyin}${rng.int(1, 99)}`
  const t = rng.int(1, 4)
  if (t === 1) return `${p.surnamePinyin}${p.givenPinyin}${rng.int(1, 99)}`
  if (t === 2) return `${rng.pick(WORDS)}${rng.pick(WORDS)}${rng.int(0, 999)}`
  if (t === 3) return genNickname(rng)
  return `${p.surnamePinyin[0]}${p.givenPinyin[0] ?? ''}${rng.int(100, 9999)}`
}

/** 昵称：30% 「小X」、70% 「XX的X」 */
export function genNickname(rng) {
  const noun = rng.pick(NICK_NOUN)
  return rng.chance(0.3) ? `小${noun}` : `${rng.pick(NICK_ADJ)}的${noun}`
}

/**
 * 邮箱。默认三模板：①姓.名拼音 ②姓名拼音+数字 ③英文词+数字。
 * pinyinLocal: true 时限定 ①②（档案模式自洽用）。
 */
export function genEmail(rng, { person, pinyinLocal = false } = {}) {
  const p = person ?? genPersonName(rng)
  const t = pinyinLocal ? rng.int(1, 2) : rng.int(1, 3)
  const local =
    t === 1
      ? `${p.surnamePinyin}.${p.givenPinyin}`
      : t === 2
        ? `${p.surnamePinyin}${p.givenPinyin}${rng.int(1, 99)}`
        : `${rng.pick(WORDS)}${rng.int(10, 999)}`
  return `${local}@${rng.pick(EMAIL_DOMAINS)}`
}
