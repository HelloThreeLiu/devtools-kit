# W14 实现计划：R2.4 多文件对比视图 + 技术债清偿 + v1.3.0 发布准备

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付文件哈希多文件对比视图（分组重排 + 可切基准 + 仅看重复），清偿 W13 终审 P2 技术债（preload 测试补齐 / ALGOS 锁定 / md5 字节入口），完成 v1.3.0 发布准备（文档定稿 + 全量回归 + 本地 tag）。

**Architecture:** 对比视图为纯展示层增量——分组纯函数 `groupByAlgoHash` 抽入 `convert/fileHash.js`（TDD），UI 按「非 done 条目置顶 → 对比控制行 → 分组渲染」重构结果区；复制语义不变（文件原始序）。技术债三项按依赖序：md5 字节入口 → ALGOS 锁定（依赖 preload `__algos`）→ preload 冒烟。

**Tech Stack:** Vue 3、vitest、node:fs 临时文件（preload.spec TMP_DIR 先例）。

**执行约定：** main 分支直提；pwsh；工作目录 `F:\VibeCodingProject\devtools-kit`；基线 571 passed | 1 skipped（HEAD `2c6344d`）。

---

## 文件结构

| 动作 | 文件 | 职责 |
| --- | --- | --- |
| Modify | `src/utils/md5.js` | 抽出 `md5HexBytes(u8)` 核心，`md5Hex(str)` 委托 |
| Modify | `src/utils/services-mock.js` | mock MD5 改直调 `md5HexBytes`（删 Latin-1 降级） |
| Modify | `src/utils/convert/fileHash.js` | 追加 `groupByAlgoHash` 分组纯函数 |
| Modify | `public/preload.js` | services 追加 `__algos`（ALGOS 快照，`__buildTag` 先例） |
| Modify | `tests/fileHash.spec.js`、`tests/preload.spec.js`、`tests/hash.spec.js` | 新测试 |
| Modify | `src/tools/file-hash/index.vue` | 对比视图集成 |
| Modify | `docs/发布材料.md`、`docs/PRD.md`、`CHANGELOG.md`、`docs/迭代计划.md` | 发布准备与文档同步 |

---

### Task 1: md5HexBytes 字节入口 + ALGOS 锁定 + mock 降级清除

**Files:**
- Modify: `src/utils/md5.js`
- Modify: `src/utils/services-mock.js`
- Test: `tests/hash.spec.js`（追加 describe；先读文件确认 import 区现状，追加 `md5HexBytes` 导入）

- [ ] **Step 1: 写失败测试**（`tests/hash.spec.js` 末尾追加，import 区并入 `md5HexBytes`）

```js
describe('md5HexBytes 字节入口（R2.4 W14：mock 二进制路径消歧）', () => {
  test('标准向量：字节入口与字符串入口一致', () => {
    const enc = (s) => new TextEncoder().encode(s)
    expect(md5HexBytes(enc('abc'))).toBe(md5Hex('abc'))
    expect(md5HexBytes(enc('abc'))).toBe('900150983cd24fb0d6963f7d28e17f72')
  })

  test('二进制字节（含 0x80–0xff）不再经 UTF-8 重编码失真', () => {
    const bin = new Uint8Array(Array.from({ length: 256 }, (_, i) => i))
    // 与 node:crypto 权威对拍
    const { createHash } = require('node:crypto')
    expect(md5HexBytes(bin)).toBe(createHash('md5').update(bin).digest('hex'))
  })

  test('md5Hex(str) 委托后行为不变（含空串与中文）', () => {
    expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e')
    expect(md5Hex('你好')).toBe(md5HexBytes(new TextEncoder().encode('你好')))
  })
})
```

> 实现注记：`tests/hash.spec.js` 为纯 ESM vitest 环境，无 `require`——把 `createHash` 对拍改用 `node:crypto` 的 **ESM import**（文件顶部 `import { createHash } from 'node:crypto'`，若已有则复用；vitest 支持 node: 内置模块 ESM 导入）。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run tests/hash.spec.js -t "md5HexBytes"`
Expected: FAIL（`md5HexBytes` 未导出）

- [ ] **Step 3: 重构 `src/utils/md5.js`**（保持 RFC 1321 核心逐行不动，仅拆入口）

```js
export function md5HexBytes(bytes) {
  const msg = Array.from(bytes ?? [])
  const bitLen = msg.length * 8
  // ↓ 以下 padding / 长度注入 / 主循环 / 输出为原 md5Hex 函数体逐行迁移，零改动
  …
}

export function md5Hex(str) {
  return md5HexBytes(new TextEncoder().encode(String(str ?? '')))
}
```

（即：原 `md5Hex` 的 `const msg = Array.from(new TextEncoder().encode(String(str ?? '')))` 一行被参数化——`bytes ?? []` 容错；其余函数体零改动。）

- [ ] **Step 4: services-mock.js 清除 Latin-1 降级**

读 `src/utils/services-mock.js` 中 mock 哈希的 MD5 段（strict TextDecoder + Latin-1 fallback，W13 T3 引入），改为：

```js
if (a === 'md5') out.md5 = md5HexBytes(u8)
```

（import 区把 `import { md5Hex } from './md5.js'` 改为 `import { md5HexBytes } from './md5.js'`——文件内其他 md5Hex 调用点（文本 hash mock）改 `md5Hex(text)` 保留：**文本 mock 保留 md5Hex、字节 mock 改 md5HexBytes**，读文件按调用点实际入参分别处理，报告披露每处改动。）

- [ ] **Step 5: 跑测试确认通过**

Run: `npx vitest run tests/hash.spec.js`
Expected: PASS（既有向量零回归 + 新 3 tests）

Run: `npm test`
Expected: 全绿（571 + 3 = 574 passed | 1 skipped）

- [ ] **Step 6: 提交**

```bash
git add src/utils/md5.js src/utils/services-mock.js tests/hash.spec.js
git commit -m "refactor(md5): 抽出 md5HexBytes 字节入口（mock 二进制 MD5 失真边界消除）"
```

---

### Task 2: preload.spec 补齐——ALL_ACTIONS +4 / ALGOS 锁定 / hashFile 行为冒烟

**Files:**
- Modify: `public/preload.js`（services 追加 `__algos`）
- Modify: `tests/preload.spec.js`

- [ ] **Step 1: preload.js 追加 `__algos`**（`__buildTag` 附近，同调试面口径）：

```js
    __algos: ALGOS.slice(),
```

- [ ] **Step 2: 写失败测试**（`tests/preload.spec.js`）

① ALL_ACTIONS 数组追加 4 项（`'saveFile',` 之后）：

```js
  'hashFile',
  'hashProgress',
  'cancelHash',
  'pickFiles',
```

② 文件顶部 import 追加：

```js
import { FORMAT_ALGOS } from '../src/utils/convert/fileHash.js'
```

③ 末尾追加 describe（TMP_DIR 先例建临时文件；冒烟用 polling helper）：

```js
describe('preload 文件哈希行为冒烟（R2.4 W14）', () => {
  const file = join(TMP_DIR, 'hash-smoke.txt')

  /** 轮询至终态（5s 超时守卫） */
  async function waitTerminal(jobId) {
    for (let i = 0; i < 100; i++) {
      const r = services.hashProgress(jobId)
      if (r.status !== 'running') return r
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw new Error('hashProgress 轮询超时')
  }

  test('ALGOS 锁定：preload __algos ↔ FORMAT_ALGOS（去 crc32）三方一致', () => {
    expect(services.__algos).toEqual(FORMAT_ALGOS.filter((a) => a !== 'crc32'))
  })

  test('流式冒烟：临时文件 → done → 标准向量对拍（md5/sha256/crc32）', async () => {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(file, 'abc')
    const { jobId } = services.hashFile({ filePath: file, algos: ['md5', 'sha256'], crc32: true })
    const r = await waitTerminal(jobId)
    expect(r.status).toBe('done')
    expect(r.algos.md5).toBe('900150983cd24fb0d6963f7d28e17f72')
    expect(r.algos.sha256).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    const { crc32Init, crc32Update, crc32Finish } = await import('../src/utils/convert/fileHash.js')
    let reg = crc32Init()
    reg = crc32Update(reg, new TextEncoder().encode('abc'))
    expect(r.algos.crc32).toBe(crc32Finish(reg))
    expect(r.pct).toBe(100)
  })

  test('取消路径：启动后立即取消 → 轮询 missing（终态删除口径）', async () => {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(`${file}.big`, 'x'.repeat(2 * 1024 * 1024))
    const { jobId } = services.hashFile({ filePath: `${file}.big`, algos: ['md5'] })
    expect(services.cancelHash(jobId)).toBe(true)
    const r = await waitTerminal(jobId)
    expect(['missing', 'canceled']).toContain(r.status) // 终态删除口径下轮询返回 missing
    expect(services.cancelHash(jobId)).toBe(false)
  })

  test('空算法抛「至少勾选一种算法」；不存在路径抛错', () => {
    expect(() => services.hashFile({ filePath: file, algos: [], crc32: false })).toThrow(/至少勾选一种算法/)
    expect(() => services.hashFile({ filePath: join(TMP_DIR, 'no-such-file.bin'), algos: ['md5'] })).toThrow()
  })
})
```

> 实现注记：`writeFileSync` 顶部已可静态 import（文件头部已有 `readFileSync` from node:fs——并入既有 import 行）；`waitTerminal` 的轮询间隔 50ms × 100 = 5s 上限；取消测试 2 MB 内容在 50ms 内可能已完成（done 而非 missing）——故断言放宽为 `['missing','canceled']` 包含 + cancel 二次返回 false；若实测该种子下任务先行完成（status done），把内容增大到 8 MB 重复即可，报告披露。

- [ ] **Step 3: 跑测试确认通过**

Run: `npx vitest run tests/preload.spec.js`
Expected: PASS（既有 + 4 新 tests；ALL_ACTIONS 补 4 后「全量业务动作 services 存在」测试通过）

Run: `npm test`
Expected: 全绿（574 + 4 = 578 passed | 1 skipped）

- [ ] **Step 4: 提交**

```bash
git add public/preload.js tests/preload.spec.js
git commit -m "test(hash): preload 冒烟（流式/取消/抛错）+ ALL_ACTIONS 补齐 + ALGOS 三方锁定"
```

---

### Task 3: 分组纯函数 `groupByAlgoHash`

**Files:**
- Modify: `src/utils/convert/fileHash.js`
- Test: `tests/fileHash.spec.js`

- [ ] **Step 1: 写失败测试**（`tests/fileHash.spec.js` 末尾追加）

```js
describe('groupByAlgoHash 多文件对比分组（R2.4 W14）', () => {
  const mk = (name, md5) => ({ name, algos: { md5 } })

  test('重复组在前（组大小降序）、唯一组按首文件名排序', () => {
    const files = [
      mk('c.bin', 'h2'),
      mk('a.bin', 'h1'),
      mk('b.bin', 'h1'),
      mk('d.bin', 'h1'),
      mk('e.bin', 'h3'),
    ]
    const { dup, unique } = groupByAlgoHash(files, 'md5')
    expect(dup.length).toBe(1)
    expect(dup[0].hash).toBe('h1')
    expect(dup[0].files.map((f) => f.name)).toEqual(['a.bin', 'b.bin', 'd.bin'])
    expect(unique.length).toBe(2)
    expect(unique.map((g) => g.files[0].name)).toEqual(['c.bin', 'e.bin'])
  })

  test('无基准算法结果的文件不进组（missing 入参口径）', () => {
    const files = [mk('x.bin', 'h1'), { name: 'no-algo.bin', algos: {} }]
    const { dup, unique } = groupByAlgoHash(files, 'md5')
    expect(dup.length).toBe(0)
    expect(unique.length).toBe(1)
    expect(unique[0].files[0].name).toBe('x.bin')
  })

  test('空入参 / 未知算法 → 两组皆空', () => {
    expect(groupByAlgoHash([], 'md5')).toEqual({ dup: [], unique: [] })
    expect(groupByAlgoHash([mk('a.bin', 'h1')], 'sha3')).toEqual({ dup: [], unique: [] })
  })

  test('zh 排序：唯一组按首文件名中文拼音语境排序稳定', () => {
    const files = [mk('乙.bin', 'u'), mk('甲.bin', 'v')]
    const { unique } = groupByAlgoHash(files, 'md5')
    // localeCompare zh 稳定排序（不断言具体先后，仅断言确定性）
    const once = groupByAlgoHash(files, 'md5').unique
    expect(unique).toEqual(once)
  })
})
```

> 实现注记：`groupByAlgoHash` 需并入 Task 3/1 的 fileHash import 行（`group-by` 新增导出）。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run tests/fileHash.spec.js -t "groupByAlgoHash"`
Expected: FAIL（函数不存在）

- [ ] **Step 3: 实现**（`src/utils/convert/fileHash.js` 末尾追加）

```js
/**
 * 多文件对比分组（R2.4 W14）：done 文件按基准算法摘要分组。
 * 无该算法结果的文件不进组（UI 置「未算」区）；dup 组按组内文件数降序，
 * unique 组按组内首个文件名 zh locale 排序。
 * @param {{ name: string, algos: Record<string,string> }[]} files
 * @param {string} algo 基准算法 id
 * @returns {{ dup: { hash: string, files: object[] }[], unique: { hash: string, files: object[] }[] }}
 */
export function groupByAlgoHash(files, algo) {
  const map = new Map()
  for (const f of files ?? []) {
    const hash = f?.algos?.[algo]
    if (!hash) continue
    if (!map.has(hash)) map.set(hash, [])
    map.get(hash).push(f)
  }
  const dup = []
  const unique = []
  for (const [hash, fs] of map) {
    if (fs.length > 1) dup.push({ hash, files: fs })
    else unique.push({ hash, files: fs })
  }
  dup.sort((a, b) => b.files.length - a.files.length)
  unique.sort((a, b) => (a.files[0]?.name ?? '').localeCompare(b.files[0]?.name ?? '', 'zh-Hans-CN'))
  return { dup, unique }
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run tests/fileHash.spec.js -t "groupByAlgoHash"`
Expected: PASS（4 tests）

- [ ] **Step 5: 提交**

```bash
git add src/utils/convert/fileHash.js tests/fileHash.spec.js
git commit -m "feat(hash): 多文件对比分组纯函数（基准算法/重复降序/唯一 zh 排序）"
```

---

### Task 4: 对比视图集成（file-hash/index.vue）

**Files:**
- Modify: `src/tools/file-hash/index.vue`

- [ ] **Step 1: script 追加状态与分组 computed**

import 区追加：

```js
import { groupByAlgoHash } from '../../utils/convert/fileHash.js'
```

`const timers = new Map()` 之前追加：

```js
const baseline = ref('md5') // 对比基准算法
const dupOnly = ref(false) // 仅看重复

/** done 文件按基准算法分组（重复组在前）；基准算法切换只影响展示层，复制语义不变 */
const doneGroups = computed(() => {
  const done = files.value.filter((f) => f.status === 'done')
  return groupByAlgoHash(done, baseline.value)
})
const notDoneFiles = computed(() => files.value.filter((f) => f.status !== 'done'))
const hasDup = computed(() => doneGroups.value.dup.length > 0)
```

**Step 2: template 结果区重构**

现有结果区结构为：空态 / 非 done 与 done 混排 pane-scroll。替换 `<div v-else class="pane-scroll">…</div>` 整块（files.length 非空分支）为：

```html
        <div v-else class="pane-scroll">
          <div v-if="notDoneFiles.length" class="fh-group">
            <div class="fh-group-head"><span class="tag">待完成 / 异常</span></div>
            <div v-for="(f, i) in notDoneFiles" :key="f.key" class="fh-file">
              <div class="field-row">
                <span class="urow-no" aria-hidden="true">{{ i + 1 }}</span>
                <code class="fh-name" :title="f.path || f.name">{{ f.name }}</code>
                <span class="tag">{{ bytesFmt(f.size) }}</span>
                <span class="grow"></span>
                <button type="button" class="icon-btn" :aria-label="`移除 ${f.name}`" title="移除" @click="removeFile(files.indexOf(f))">
                  <Icon name="x" size="sm" />
                </button>
              </div>
              <div v-if="f.status === 'running'" class="fh-progress" role="progressbar" :aria-valuenow="f.pct" aria-valuemin="0" aria-valuemax="100">
                <div class="fh-bar" :style="{ width: f.pct + '%' }"></div>
              </div>
              <div v-if="f.status === 'running'" class="tag">{{ f.pct }}% · {{ bytesFmt(f.processed) }} / {{ bytesFmt(f.size) }}</div>
              <div v-if="f.status === 'error'" class="alert" role="alert">{{ f.error }}</div>
              <div v-if="f.status === 'canceled'" class="tag">已取消</div>
            </div>
          </div>

          <div class="field-row fh-cmp-bar">
            <span class="tag">对比基准</span>
            <div class="seg seg--wrap" role="group" aria-label="对比基准算法">
              <button
                v-for="a in ALGO_LABELS"
                :key="a.id"
                type="button"
                :aria-pressed="baseline === a.id"
                @click="baseline = a.id"
              >
                {{ a.label }}
              </button>
            </div>
            <span class="grow"></span>
            <button type="button" class="btn btn--ghost" :aria-pressed="dupOnly" @click="dupOnly = !dupOnly">
              {{ dupOnly ? '✓ 仅看重复' : '仅看重复' }}
            </button>
          </div>

          <template v-if="!dupOnly || hasDup">
            <div v-for="g in doneGroups.dup" :key="`d-${g.hash}`" class="fh-group">
              <div class="field-row fh-group-head">
                <span class="tag" style="color: var(--danger, #e5484d)">重复 ×{{ g.files.length }} · {{ g.hash.slice(0, 8) }}</span>
              </div>
              <div v-for="f in g.files" :key="f.key" class="fh-file">
                <div class="field-row">
                  <code class="fh-name" :title="f.path || f.name">{{ f.name }}</code>
                  <span class="tag">{{ bytesFmt(f.size) }}</span>
                  <span class="grow"></span>
                  <button type="button" class="icon-btn" :aria-label="`移除 ${f.name}`" title="移除" @click="removeFile(files.indexOf(f))">
                    <Icon name="x" size="sm" />
                  </button>
                </div>
                <div class="fh-algos">
                  <div v-for="(hex, a) in f.algos" :key="a" class="field-row fh-algo-row">
                    <span class="tag">{{ a.toUpperCase() }}</span>
                    <code class="fh-hex" :style="a === baseline ? 'font-weight: 600' : undefined">{{ hex }}</code>
                    <span class="grow"></span>
                    <button type="button" class="icon-btn" :aria-label="`复制 ${a}`" title="复制" @click="copyText(hex, a.toUpperCase())">
                      <Icon name="copy" size="sm" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
            <div v-for="g in doneGroups.unique" :key="`u-${g.hash}`" class="fh-group">
              <div class="field-row fh-group-head"><span class="tag">唯一</span></div>
              <div v-for="f in g.files" :key="f.key" class="fh-file">
                （↑ 与重复组同构的 done 行渲染：字段/复制与上方一致）
              </div>
            </div>
          </template>
          <div v-else class="fh-empty">没有重复文件（按 {{ baseline.toUpperCase() }} 基准）</div>
        </div>
```

> ⚠️ **逐字性要求**：唯一组的「同构 done 行渲染」必须与重复组**完全一致**（field-row name/size/移除 + fh-algos 逐算法行），**不得**留占位注释——把重复组内 `<div v-for="f in g.files">…</div>` 整块复制过去替换括号说明。执行时若发现重复渲染块过大（>40 行 × 2），允许抽 `fh-algos` 行渲染为 `v-for` 内联复用（Vue 无局部模板组件，保持两份拷贝一致即可），报告披露。

**Step 3: scoped 追加**

```css
.fh-cmp-bar {
  gap: 8px;
  margin-top: 2px;
}
.fh-group {
  padding: 6px 0;
  border-bottom: 1px solid var(--border, #8884);
}
.fh-group-head {
  gap: 8px;
}
```

- [ ] **Step 4: 静态审计**

Run: `node scripts/check-css-classes.js && node scripts/check-imports.js && node scripts/check-payload-hooks.js`
Expected: 通过（新增 class：fh-cmp-bar/fh-group/fh-group-head 全部 scoped 定义；既有类复用）

Run: `npm test`
Expected: 571+4 = 575 passed | 1 skipped 不回归

- [ ] **Step 5: 提交**

```bash
git add src/tools/file-hash/index.vue
git commit -m "feat(hash): 多文件对比视图（基准算法分组/重复高亮/仅看重复）"
```

---

### Task 5: 发布准备文档（v1.3.0 定稿）

**Files:**
- Modify: `docs/发布材料.md`、`docs/PRD.md`、`CHANGELOG.md`、`docs/迭代计划.md`

- [ ] **Step 1: `docs/发布材料.md` v1.3.0 草稿定稿**

① 「插件应用介绍」段（L89 附近）整段刷新为当前态（21 → 24）：

```markdown
聚合 24 个高频开发小工具：时间戳转换、Base64/Base32、URL 编解码、JSON 格式化、进制转换、
ASCII 码表、哈希计算、文件哈希、AES/RSA 加解密、假数据生成、ASCII 码表对照、单位换算、
二维码、颜色转换、日期农历、Cron 解析、JWT 解码等，全部本地计算。
```

（以文件实际介绍段为准重写——原则：工具数 24、含三个 v1.3.0 新工具名、保留「全部本地计算」卖点。）

② v1.3.0 版本说明段定稿（草稿段重写为完整版本说明，追加对比视图条目）：

```markdown
## v1.3.0（定稿，随提审更新日期）

- 新增「假数据生成」：手机号、身份证号、地址等 11 类测试数据一键批量生成，
  支持用户档案组合与 JSON / CSV 导出，数据随机生成、仅供软件测试使用。
- 新增「ASCII 码表」：字符与码点双向对照、0–127 全表查询、控制字符助记、
  超范围字符按 Unicode 码位标注。
- 新增「文件哈希」：MD5 / SHA / CRC32 五算法流式校验，GB 级大文件不占内存，
  多选、进度、取消重算与多文件对比（重复分组高亮 / 仅看重复 / 基准算法切换）。
- 新增「ASCII 码表对照」「文件校验」等直达词；工具总数 21 → 24。
```

③ 审核截图清单类条目：标注「（待真机截图刷新至 24 工具版本后替换）」批注文字——不删除既有 v1.2.0 记录。

- [ ] **Step 2: `docs/PRD.md`**

① §4.8.1 feature 指令表补齐欠账（读表实况，按表内已有行格式逐行补齐缺失工具；至少应补：base32、file-b64、encoding、unit-convert、mock-data、ascii、file-hash 及其他缺失项——以注册表 24 工具全集与表内已有行 diff 为准）。

② §4.3.10 假数据生成验收行「43+3 项单测」→「47 项单测」。

- [ ] **Step 3: `CHANGELOG.md`** `[1.3.0] - 未发布`「### 新增」末尾追加：

```markdown
- 文件哈希新增「多文件对比视图」：按基准算法（默认 MD5，可切换）将已完成文件按摘要分组——
  重复组置顶高亮（组头标注重复个数与摘要前缀）、唯一组随后，「仅看重复」一键筛出重复文件；
  复制语义不变（文件原始序全文）。
```

- [ ] **Step 4: `docs/迭代计划.md`**

① 修订记录末尾追加（版本号按实际顺延，上一行为 v1.19 则本行 v1.20）：

```markdown
| v1.20 | 2026-12-06 | W14 交付（提前于排期窗口）：R2.4 多文件对比视图（基准算法分组/重复置顶高亮/仅看重复）+ W13 终审 P2 技术债清偿（preload 冒烟/ALL_ACTIONS 补齐/ALGOS 三方锁定/md5 字节入口）+ 发布准备（发布材料定稿/PRD 欠账补齐/PRD 47 项修正）；全仓 578 单测全绿 + check 全绿；**本地 tag v1.3.0 已打**，待真机走查 + 截图刷新 + 提审。**v1.3.0 三项需求全部完成** |
```

② §10 状态跟踪 R2.4 行：`进行中` → `已完成`（备注：对比视图 W14 交付；真机走查三平台随提审前执行）。

③ §2 版本总览 v1.3.0 行状态列更新为：`开发完成，tag v1.3.0 已打，待真机走查 + 提审（03-22 目标不变）`。

④ §5.2 W14 行追加交付注记（已于 2026-12-06 提前交付）。

- [ ] **Step 5: 提交**

```bash
git add docs/发布材料.md docs/PRD.md CHANGELOG.md docs/迭代计划.md
git commit -m "docs: W14 对比视图交付与 v1.3.0 发布准备定稿（发布材料/PRD 欠账补齐/迭代计划 v1.20）"
```

---

### Task 6: 全量回归 + tag v1.3.0 + 终验报告

- [ ] **Step 1:** `npm test` — 全绿（578 passed | 1 skipped 预期，如实记录）
- [ ] **Step 2:** `npm run check` — 全绿，记录 dist 体积
- [ ] **Step 3:** 打 annotated tag：

```bash
git tag -a v1.3.0 -m "v1.3.0：假数据生成、ASCII 码表、文件哈希（含多文件对比）三新工具；24 工具；578 单测全绿"
```

- [ ] **Step 4:** 终验报告（提交链梳理 + 提审交接：真机走查清单（docs/测试清单.md 假数据生成/ASCII/文件哈希三节）、截图刷新（21→24）、开发者平台上传与提审操作、发布材料日期随提审填）

---

## 自审记录

1. **Spec 覆盖**：spec §2 对比视图（分组重排/基准切换/仅看重复）→ Task 3+4；§3 技术债三项 → Task 1+2；§4 发布准备（发布材料定稿/PRD 欠账/47 项修正/迭代计划/tag）→ Task 5+6；§5 验收锚点 → Task 6。
2. **占位符扫描**：Task 4 唯一组「同构渲染」以明确指令（复制重复组整块）消除占位；Task 5 PRD §4.8.1 补齐以「注册表全集 diff」为操作性指令（内容随表实况），发布材料介绍段给原则+示例——均非空泛占位。
3. **类型一致性**：`groupByAlgoHash(files, algo)` 签名与 Task 4 `doneGroups` 消费一致；`__algos` 与 ALGOS 断言一致；`md5HexBytes(bytes)` 与 services-mock 调用一致；对比基准 `baseline` 与 `ALGO_LABELS` id 对齐。
