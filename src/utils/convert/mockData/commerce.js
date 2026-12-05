/**
 * 假数据生成 · 商务三类：公司名称 / 银行卡号 / 车牌号（R3.1）
 * 银行卡：BIN + 随机位 + Luhn 校验位（ISO/IEC 7812-1）；车牌：序号组合为简化模拟，
 * 保证格式合法（省份简称与机关字母真实），不含 I/O。
 */
import { PROVINCES } from './data/regions.js'
import { BANK_BINS } from './data/banks.js'
import { PLATE_SERIAL_CHARS, PROVINCE_PLATES } from './data/plates.js'
import { COMPANY_FONTS, COMPANY_INDUSTRIES, ORG_FORMS } from './data/words.js'

/** Luhn 校验（容错空白；非纯数字或长度 <2 返回 false） */
export function luhnCheck(num) {
  const s = String(num ?? '').replace(/\s+/g, '')
  if (!/^\d{2,}$/.test(s)) return false
  let sum = 0
  let dbl = false
  for (let i = s.length - 1; i >= 0; i--) {
    let d = s.charCodeAt(i) - 48
    if (dbl) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    dbl = !dbl
  }
  return sum % 10 === 0
}

/** 由不含校验位的主体计算 Luhn 校验位（返回 0–9 字符；非纯数字输入返回空串） */
export function luhnCheckDigit(partial) {
  const s = String(partial ?? '')
  if (!/^\d+$/.test(s)) return ''
  let sum = 0
  let dbl = true
  for (let i = s.length - 1; i >= 0; i--) {
    let d = s.charCodeAt(i) - 48
    if (dbl) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    dbl = !dbl
  }
  return String((10 - (sum % 10)) % 10)
}

/** 银行卡号：BIN + 随机位 + Luhn 校验位 */
export function genBankCard(rng) {
  const [bin, , len] = rng.pick(BANK_BINS)
  let body = bin
  for (let i = 0; i < len - 7; i++) body += String(rng.int(0, 9))
  return body + luhnCheckDigit(body)
}

/** 银行名（前缀匹配 BIN 表；未命中返回空串） */
export function bankOf(card) {
  const s = String(card ?? '').trim()
  const hit = BANK_BINS.find(([bin]) => s.startsWith(bin))
  return hit ? hit[1] : ''
}

/** 公司名称：{市名}{字号}{行业}{组织形式}（组织形式按 ORG_FORMS 权重 70/12/10/8 加权） */
export function genCompany(rng) {
  const prov = rng.pick(PROVINCES)
  const city = rng.pick(prov.cities)
  return `${city.name}${rng.pick(COMPANY_FONTS)}${rng.pick(COMPANY_INDUSTRIES)}${rng.weighted(ORG_FORMS)[0]}`
}

/** 车牌序号随机字符 */
function serialChar(rng) {
  return PLATE_SERIAL_CHARS[rng.int(0, PLATE_SERIAL_CHARS.length - 1)]
}

/**
 * 车牌号。普通：简称+机关字母+5 位序号（首位字母 25% / 数字 75%，避开 I/O）；
 * 新能源：D/F + 6 位序号（序号 = D/F 前缀 + 5 位随机）。
 * @param {{ newEnergy?: boolean }} [opts]
 */
export function genPlate(rng, { newEnergy = false } = {}) {
  const [abbr, letters] = rng.pick(PROVINCE_PLATES)
  const office = letters[rng.int(0, letters.length - 1)]
  let serial = ''
  if (newEnergy) {
    serial += rng.chance(0.5) ? 'D' : 'F'
  } else {
    // 首位：字母（24 个，slice(10) 起）概率 25% / 数字概率 75%
    serial += rng.chance(0.25) ? PLATE_SERIAL_CHARS.slice(10)[rng.int(0, 23)] : String(rng.int(0, 9))
  }
  const rest = newEnergy ? 5 : 4
  for (let i = 0; i < rest; i++) serial += serialChar(rng)
  return `${abbr}${office}${serial}`
}
