/**
 * 假数据生成 · 统一入口（R3.1）
 * MOCK_TYPES：W12 UI 的类型注册表（id / label / gen）；generateMock：统一批量出口。
 * 产出恒为 string[]（ipv6 取 compact 形式）；档案模式走 generateProfiles（profile.js）。
 */
import { genAddress, genIdCard, genSchool } from './civic.js'
import { genBankCard, genCompany, genPlate } from './commerce.js'
import { genIpv4, genIpv6 } from './network.js'
import { genEmail, genPersonName, genPhone, genUsername } from './person.js'
import { createDefaultRng, generateUnique } from './rng.js'

export { createDefaultRng, createRng, generateUnique } from './rng.js'
export { genProfile, generateProfiles, ageFromBirth } from './profile.js'
export { validateIdCard, idChecksum, randomBirth, regionPick } from './civic.js'
export { PROVINCE_OPTIONS } from './data/regions.js'
export { luhnCheck, luhnCheckDigit, bankOf } from './commerce.js'
export { compressV6, v4SpecialClass } from './network.js'

/** 页脚免责声明（spec §2 定稿文案，W12 UI 单一出处） */
export const MOCK_DISCLAIMER = '本工具所有数据均为随机生成，可能与真实信息雷同，仅供软件开发测试使用，请勿用于非法用途。'

/** 类型注册表：spec 11 类口径（IP 拆 v4/v6 → 12 项），W12 UI 直接消费 */
export const MOCK_TYPES = [
  { id: 'phone', label: '手机号', gen: (rng) => genPhone(rng) },
  { id: 'name', label: '人名', gen: (rng) => genPersonName(rng).text },
  { id: 'username', label: '用户名/昵称', gen: (rng, opts = {}) => genUsername(rng, opts) },
  { id: 'email', label: '邮箱', gen: (rng, opts = {}) => genEmail(rng, opts) },
  { id: 'idcard', label: '身份证号', gen: (rng, opts = {}) => genIdCard(rng, opts) },
  { id: 'address', label: '小区地址', gen: (rng) => genAddress(rng) },
  { id: 'school', label: '学校名称', gen: (rng) => genSchool(rng) },
  { id: 'company', label: '公司名称', gen: (rng) => genCompany(rng) },
  { id: 'ipv4', label: 'IP 地址 (IPv4)', gen: (rng, opts = {}) => genIpv4(rng, opts) },
  { id: 'ipv6', label: 'IP 地址 (IPv6)', gen: (rng) => genIpv6(rng).compact },
  { id: 'bankcard', label: '银行卡号', gen: (rng) => genBankCard(rng) },
  { id: 'plate', label: '车牌号', gen: (rng, opts = {}) => genPlate(rng, opts) },
]

/**
 * 统一批量入口。
 * @param {string} typeId MOCK_TYPES.id
 * @param {number} count 1–100
 * @param {{ rng?, unique?, ...typeOpts }} [opts] 其余键透传给类型 gen（province/includePrivate/newEnergy 等）
 */
export function generateMock(typeId, count, opts = {}) {
  const t = MOCK_TYPES.find((x) => x.id === typeId)
  if (!t) throw new Error(`未知假数据类型：${typeId}`)
  const { rng, unique, ...typeOpts } = opts
  const rngFn = rng ?? createDefaultRng()
  return generateUnique(count, (r) => t.gen(r, typeOpts), rngFn, unique ?? true)
}
