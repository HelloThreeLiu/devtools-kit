/**
 * 假数据生成 · 导出三格式（R3.1，W12）
 * 行文本 / JSON / CSV 纯函数；档案 CSV 表头固定 11 字段（与 genProfile 返回键一致）。
 */

const PROFILE_KEYS = [
  'name', 'gender', 'birth', 'age', 'phone', 'email',
  'username', 'idCard', 'address', 'company', 'bankCard',
]

/** 行文本：每行一条 */
export function listToText(list) {
  return (list ?? []).join('\n')
}

/** JSON：两空格缩进数组 */
export function listToJson(list) {
  return JSON.stringify(list ?? [], null, 2)
}

/** CSV 字段转义：含 逗号/引号/换行 时整段加引号、内部引号翻倍 */
export function csvEscape(value) {
  const s = String(value ?? '')
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

/** 类型模式 CSV：单列（表头 value） */
export function listToCsv(list, header = 'value') {
  return [header, ...(list ?? []).map((v) => csvEscape(v))].join('\n')
}

/** 档案行文本：每条按字段顺序多行 `key: value`，档案间空行分隔 */
export function profilesToText(profiles) {
  return (profiles ?? [])
    .map((p) => PROFILE_KEYS.map((k) => `${k}: ${p[k] ?? ''}`).join('\n'))
    .join('\n\n')
}

/** 档案 JSON：两空格缩进对象数组 */
export function profilesToJson(profiles) {
  return JSON.stringify(profiles ?? [], null, 2)
}

/** 档案 CSV：首行 11 字段表头 + 转义数据行 */
export function profilesToCsv(profiles) {
  const rows = (profiles ?? []).map((p) => PROFILE_KEYS.map((k) => csvEscape(p[k])).join(','))
  return [PROFILE_KEYS.join(','), ...rows].join('\n')
}
