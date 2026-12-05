# W13 设计文档：R2.3 ASCII 码表 + R2.4 文件哈希核心

- 日期：2026-12-05
- 状态：设计已确认（待实现）
- 需求编号：R2.3（ASCII 码表，1.5d）+ R2.4（文件哈希核心，本批 4d；多文件对比视图留 W14）
- 关联：迭代计划 §5（W13 排期）/ §5.3（验收要点）/ §10

## 1. 已确认决策（2026-12-05 产品澄清）

| 决策点 | 结论 |
| --- | --- |
| 哈希算法集合 | MD5 / SHA-1 / SHA-256 / SHA-512（对齐既有文本哈希工具）+ **CRC32**（自实现表驱动 ≈40 行，标准向量 `'123456789' → cbf43926` 钉死）；默认仅 MD5，全选/清空快捷 |
| ASCII 超范围字符 | Unicode 码点照常入表（`中 U+4E2D`）+「非 ASCII」徽标，不丢信息 |
| 文件来源 | 「选择文件」= preload `showOpenDialog` 多选（真实绝对路径，同 saveFile 先例）；拖拽 = 尽力入口（`webUtils.getPathForFile` → `File.path` 双形态，取不到则拖拽入口置灰提示）——**双形态真机走查确认** |
| 范围切分 | W13：ascii 整页 + file-hash 计算核心（列表/勾选/进度/取消/重算/结果复制/历史）；W14：多文件对比视图（相同/不同分组高亮、一键筛重复）+ 全量回归 + v1.3.0 发布准备 |

## 2. R2.3 ASCII 码表（新工具 `ascii`，「文本生成」分类，P1）

- 双向双页签：「文本 → 码点」逐字符对照表（字符 | 十进制 | 十六进制 | 助记/徽标）；「码点 → 文本」（十进制/十六进制混合容错解析：`0x`/`0X` 前缀或 `h` 后缀按十六进制，否则十进制；无效 token 报错带位置与原因）；
- 0–127 全表查询：默认态可滚动全表；控制字符 0–31 与 127 显示助记名（NUL…DEL 33 项），0x20 显示 SP；
- 超 0x7F：Unicode 码点 + 「非 ASCII」徽标；
- 纯函数 `src/utils/convert/ascii.js`：`textToAsciiRows` / `parseCodePoints` / `ASCII_TABLE` / `CTRL_NAMES`；
- cmds ≤5：`ascii` `ASCII码表` `码表` `ASCII对照` `ASCII表`；历史：input = 输入文本（截断），output = 对照首行/反向结果（截 200）。

## 3. R2.4 文件哈希核心（新工具 `file-hash`，「编解码」分类，P1）

- 文件列表多选（对话框多选 + 拖拽尽力）：文件名 / 大小 / 移除；
- 算法勾选 5 项 + 全选/清空；流式：preload `hashFile({ filePath, algos, crc32, onProgress, jobId })` + `cancelHash(jobId)`——`fs.createReadStream`（1 MiB）多算法一次遍历逐块 update，CRC32 同循环表驱动，进度 ≥1% 节流；hex 小写恒定（与 hash 工具口径一致）；取消/重算可用（验收项）；
- 对拍验收：`abc` → MD5 `90015098…` / SHA-256 `ba7816bf…` 标准向量；CRC32 标准向量；空文件向量；与 certutil / shasum 真机对拍；
- 可测性：CRC32 与向量常量抽纯函数 `src/utils/convert/fileHash.js`（vitest 全覆盖）；preload 桥接薄层（build/审计/真机验证，仿 rsa.spec 双实现先例）；
- services-mock：浏览器调试降级（File→ArrayBuffer 一次性读 + CRC32 分块 + WebCrypto digest）；
- cmds ≤5：`文件哈希` `文件校验` `文件MD5` `校验` `filehash`；历史：input = `N 个文件`，output = 首文件 MD5 截 200。

## 4. 工程决策

- **⚠️ 历史白名单扩容**：本批新增 2 工具（第 23/24 个）触满 24 上限——`MAX_HISTORY_TOOLS` **24 → 28**，同批落审计；
- icons：新增 `ascii`（A 字形 + 码点）、`file-hash`（文档 + 指纹线）两枚 24 网格单线图标；
- preload「最小暴露」追加三项业务动作：`hashFile` / `cancelHash` / `pickFiles`（多选对话框），路径复用 `validateDialogPath` + `fs.statSync` isFile 校验；
- 不做（YAGNI）：SHA3/Keccak、二进制列、重复项标注（W14 对比视图时定）、哈希大写切换、文件对比 W13 提前。

## 5. 工作量与排期

ascii 1.5d + file-hash 核心 ≈ 4d + 拖拽双形态 0.5d ≈ **6 人日**（W13 窗口 5 人日，超出 0.5d 由 W14 缓冲吸收；v1.3.0 提审 2027-03-22 不变）。

## 6. 验收锚点

迭代计划 §5.3 R2.3 / R2.4 验收要点 + 本文件决策表；R2.4「2 GB 不爆内存 / 进度实时 / certutil·shasum 一致 / 取消重算 / 三平台」属真机走查项，进 `docs/测试清单.md`。
