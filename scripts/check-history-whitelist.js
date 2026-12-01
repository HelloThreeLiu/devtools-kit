/* 注册表 ↔ preload 历史白名单一致性审计
   HISTORY_TOOL_IDS 是 history 写入的一票否决白名单：注册表新增工具若漏登记，
   preload 会整单拒写 history.json——全插件历史静默失效，且 services mock 不执行
   白名单、单测与浏览器冒烟均测不到（R2.9 审查实际踩中后加固）。
   本检查静态比对 src/tools/index.js 工具 id 与 public/preload.js 白名单，
   并核对 MAX_HISTORY_TOOLS 容量；漂移即退出 1。 */
const fs = require('fs')

const registrySrc = fs.readFileSync('src/tools/index.js', 'utf-8')
const preloadSrc = fs.readFileSync('public/preload.js', 'utf-8')

/* 工具条目特征：id 与 code 成对且同值（分类条目只有 id，不会误入） */
const registry = [...registrySrc.matchAll(/id:\s*'([^']+)',\s*\n\s*code:\s*'\1',/g)].map((m) => m[1])

const block = preloadSrc.match(/const HISTORY_TOOL_IDS = new Set\(\[([\s\S]*?)\]\)/)
const whitelist = block ? [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : []
const maxTools = Number(preloadSrc.match(/MAX_HISTORY_TOOLS = (\d+)/)?.[1] ?? 0)

const problems = []
if (!registry.length) problems.push('未能从 src/tools/index.js 解析出工具注册表（id+code 成对条目）')
if (!whitelist.length) problems.push('未能从 public/preload.js 解析出 HISTORY_TOOL_IDS')
for (const id of missing(registry, whitelist)) {
  problems.push(`注册表工具 "${id}" 未登记 preload HISTORY_TOOL_IDS（将静默拒写全部历史）`)
}
for (const id of missing(whitelist, registry)) {
  problems.push(`HISTORY_TOOL_IDS 含注册表中不存在的 id "${id}"（建议清理）`)
}
if (registry.length > maxTools) {
  problems.push(`注册表工具数 ${registry.length} 超过 MAX_HISTORY_TOOLS=${maxTools}（历史写入将被截断）`)
}

if (problems.length) {
  console.log(problems.join('; '))
  process.exit(1)
}
console.log(`${registry.length} 个工具与 preload 历史白名单一致（容量 ${maxTools}）`)

function missing(from, inList) {
  return from.filter((id) => !inList.includes(id))
}
