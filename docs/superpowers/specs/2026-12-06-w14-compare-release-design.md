# W14 设计文档：R2.4 多文件对比视图 + 技术债清偿 + v1.3.0 发布准备

- 日期：2026-12-06
- 状态：设计已确认（待实现）
- 需求编号：R2.4 收尾（对比视图，≈1d）+ W13 终审 P2 技术债（≈1d）+ 发布准备（≈1d）
- 关联：迭代计划 §5.2 W14（「R2.4 多文件对比 + 全量回归 + 发布准备 → v1.3.0 tag，03-22 提审」）/ W13 终审交接清单

## 1. 已确认决策（2026-12-06 产品澄清）

| 决策点 | 结论 |
| --- | --- |
| 对比交互形态 | 分组重排 + 可切基准：done 文件按基准算法摘要分组渲染（重复组在前按组大小降序、组头「重复 ×N · hash 前 8 位」；唯一组按文件名排序）+「仅看重复」开关；基准算法可切换（默认 MD5，五算法可选） |
| git tag 归属 | 控制器完成发布准备后打本地 annotated tag `v1.3.0`；真机走查 + 截图 + 开发者平台提审由用户执行 |
| 技术债范围 | W13 终审 P2 两项全纳入：preload.spec 补 hashFile 行为冒烟 + ALL_ACTIONS 静态清单补 4 动作；ALGOS 三方 parity 断言；md5.js 加 Uint8Array 入口（消灭 mock Latin-1 降级） |

## 2. 对比视图设计

- 数据源：`files` 中 `status === 'done'` 的条目（`f.algos` 摘要表 + name/size，W13 已齐备），纯展示层增量不动契约；
- 分组纯函数 `convert/fileHash.js :: groupByAlgoHash(files, algo)`：按基准算法摘要分组 → `{ dup, unique }`（dup 按组内文件数降序、unique 按首文件名 zh 排序）；无该算法结果的文件不进组；
- UI：非 done 条目（计算中/出错/取消）置顶按原样渲染 → 对比控制行（基准 seg + 仅看重复 toggle）→ 分组渲染（dup 组 danger 色调组头，unique 组 muted 组头；dupOnly 时隐藏 unique 组 + 空态提示）；
- 复制语义不变：复制全部/Ctrl+Enter 仍为文件原始序全文（对比仅影响展示层）。

## 3. 技术债清偿设计

- `md5.js`：抽出 `md5HexBytes(u8)` 核心（padding/循环原样），`md5Hex(str)` 委托 `TextEncoder`——mock 侧 `md5ArgOfBytes` Latin-1 降级路径删除，改直调 `md5HexBytes`（二进制 MD5 失真边界消除）；
- `preload.js`：services 追加 `__algos: ALGOS.slice()`（`__buildTag` 先例）；
- `preload.spec.js`：ALL_ACTIONS 补 `hashFile/hashProgress/cancelHash/pickFiles`；新增 hashFile 行为冒烟（TMP_DIR 临时文件 → 启动 → 轮询 done → md5/sha256 标准向量 + CRC32 对纯函数；cancel → missing；空算法抛错）+ ALGOS 三方锁定断言（`services.__algos` ↔ `FORMAT_ALGOS` 去 crc32）。

## 4. 发布准备（v1.3.0）

- `docs/发布材料.md`：v1.3.0 草稿定稿——介绍段 21→24、工具清单补假数据生成/ASCII 码表/文件哈希、版本说明完整化（含对比视图）；对比视图（v1.3.0 内交付，CHANGELOG 追加条目）；
- `docs/PRD.md`：§4.8.1 feature 指令表补齐 9 个欠账工具（base32/file-b64/encoding/unit-convert/mock-data/ascii/file-hash 等，读表实况补齐）；§4.3.10 验收行「43+3 项」→「47 项」；
- `docs/迭代计划.md`：v1.20 修订行（W14 交付 + 发布准备）、§10 R2.4 → 已完成、§2 总览 v1.3.0 → 待提审（tag v1.3.0 已打）；
- **tag**：全量回归 + check 全绿后打本地 annotated tag `v1.3.0`；**提审（真机走查、截图刷新、开发者平台上传）由用户执行**；
- README:14 截图说明行「21 个工具」不动（旧截图自洽），随用户换图同批刷新（登记为提审清单项）。

## 5. 验收锚点

迭代计划 §5.3 R2.4 验收「多文件对比分组正确/一键筛出重复」+ W13 终审交接表 P2 项全清 + 发布门槛 §8.2（全需求 DoD / 真机走查（用户）/ 文档同步 / 体积 ≤10 MB / tag）。
