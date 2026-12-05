/**
 * 假数据生成 · 用户档案组合（R3.1，★可裁剪项）
 * 字段自洽（spec §5）：性别先定 → 名池按性别；身份证生日 = 档案生日、顺序码奇偶 = 性别；
 * 邮箱/用户名 = 姓名拼音（pinyinOnly/pinyinLocal）；住址省 = 身份证省。
 * 批量以身份证号为唯一键去重。
 */
import { genAddress, genIdCard, randomBirth, regionPick } from './civic.js'
import { genBankCard, genCompany } from './commerce.js'
import { genEmail, genPersonName, genPhone, genUsername } from './person.js'
import { createDefaultRng } from './rng.js'

/**
 * 出生日期 → 周岁。
 * @param {string} birth 'YYYY-MM-DD'
 * @param {Date|number|string} [now]
 */
export function ageFromBirth(birth, now = new Date()) {
  const [y, m, d] = String(birth).split('-').map(Number)
  const n = now instanceof Date ? now : new Date(now)
  let age = n.getFullYear() - y
  const nm = n.getMonth() + 1
  const nd = n.getDate()
  if (nm < m || (nm === m && nd < d)) age--
  return age
}

/**
 * 生成单条用户档案。
 * @param {object} rng createRng 实例
 * @param {{ now?: Date|number|string }} [opts]
 *        now 仅作用于 age（生成时刻周岁）；birth 恒为随机产物；ageFromBirth 对垃圾输入静默返回 NaN
 * @returns {{name,gender,birth,age,phone,email,username,idCard,address,company,bankCard}}
 */
export function genProfile(rng, { now } = {}) {
  const gender = rng.chance(0.5) ? 'male' : 'female'
  const person = genPersonName(rng, { gender })
  const birth = randomBirth(rng)
  const region = regionPick(rng)
  return {
    name: person.text,
    gender,
    birth,
    age: ageFromBirth(birth, now),
    phone: genPhone(rng),
    email: genEmail(rng, { person, pinyinLocal: true }),
    username: genUsername(rng, { person, pinyinOnly: true }),
    idCard: genIdCard(rng, { province: region.prov.code, gender, birth }),
    address: genAddress(rng, region),
    company: genCompany(rng),
    bankCard: genBankCard(rng),
  }
}

/**
 * 批量档案（1–100），身份证号唯一键去重（重抽上限 10 次/项，仍重复则保留）。
 * 注：generateUnique 按字符串键 Set 判重，档案为对象（引用恒异）会导致去重失效，
 * 故此处以 p.idCard 为键手写同款循环（收敛/重抽/保留契约与 generateUnique 一致）。
 * @param {number} count
 * @param {{ rng?, now? }} [opts]
 */
export function generateProfiles(count, { rng = createDefaultRng(), now } = {}) {
  const n = Math.min(100, Math.max(1, Math.floor(Number(count) || 1)))
  const out = []
  const seen = new Set()
  for (let i = 0; i < n; i++) {
    let p = genProfile(rng, { now })
    for (let t = 0; t < 10 && seen.has(p.idCard); t++) p = genProfile(rng, { now })
    seen.add(p.idCard)
    out.push(p)
  }
  return out
}

/**
 * 生成单条档案（键契约护栏用）：与 genProfile 同键同序，值为确定性样例。
 * exporters PROFILE_KEYS / Task 3 护栏测试消费；勿用于业务生成。
 */
export function genProfileForKeys(rng) {
  const p = genProfile(rng)
  return p
}
