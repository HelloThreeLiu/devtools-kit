# W10 批次（R2.2 进制增强：Hex↔文本 / 小数进制）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付 v1.2.0 最后一项需求 R2.2：进制转换工具增强——① Hex ↔ UTF-8 文本双向（容忍空格 / 逗号 / `0x` 前缀，输出格式可选）；② 2/8/10/16 进制小数点支持（精确有理数运算，52 位小数上限 + 循环截断提示）。完成后 v1.2 全部需求（R1.3 / R1.8 / R2.1 / R2.2 / R2.5 / R2.7 / R2.9）交付完毕。需求与验收基准见 [迭代计划](../../迭代计划.md) §4.3 R2.2。

**Architecture:** 纯函数扩展 `src/utils/convert/radix.js`：保留既有整数 API `convertRadix`（向后兼容）；新增 `convertRadixFractional(input, base)`——输入解析为精确有理数 `num/den`（BigInt，den = 进制^小数位数），目标进制用「乘基取整」逐位展开，52 位内余数为零即精确，否则标记 `truncatedAt`；新增 `textToHex(input, { format })` / `hexToText(input)`（TextEncoder / fatal TextDecoder）。UI `src/tools/radix/index.vue` 顶部加模式页签（数值转换 / Hex ↔ 文本）。

**Tech Stack:** Vue 3 `<script setup>`、vitest、零新增依赖（BigInt 有理数）。

**项目既有约定（实现者必读）：** 纯函数不依赖 DOM；每任务跑测试并提交，中文 conventional 前缀；本批次为既有工具增强——无新增 feature / 图标 / 白名单改动，仅工具页内扩展。

**设计决策（实现与评审以此为准）：**

| # | 决策 | 理由 |
| --- | --- | --- |
| D1 | 小数用 BigInt 精确有理数（num/den），不做浮点 | 验收 `19.625 ↔ 10011.101` 双向精确；浮点会引入 2^-49 类噪声 |
| D2 | 分数展开「乘基取整」：余数 ×B ÷den 逐位；52 位内余数归零 → 精确；否则 `truncatedAt = 52` 并标注「循环小数已截断」 | 计划原文：精度上限 52 位（IEEE 754 双精度尾数）+ 截断提示 |
| D3 | 小数位解析保留前导零语义（`0.0625` 的 den = 进制⁴）；接受 `.5` / `19.` 省略侧（空侧按 0） | 常见书写习惯 |
| D4 | 前缀自动识别（0b/0o/0x）与小数共存：前缀覆盖整数侧与小数侧的进制解释 | 与既有整数行为一致 |
| D5 | 输出小数部分去除尾随零；纯整数结果不带小数点；`isInteger` 标记控制 UI 的三十六进制行（仅整数显示） | 三十六进制小数超出本版范围（计划限定 2/8/10/16） |
| D6 | hexToText 剥离全部空白 / 逗号 / `0x` 前缀后校验：非法字符报含位置、奇数长度报原因、fatal UTF-8 解码失败报「不是有效的 UTF-8 文本」 | 验收：非法 hex（奇数长度等）报错含原因 |
| D7 | textToHex 输出恒为大写；格式 `contiguous`（E4BD…）/ `spaced`（E4 BD …）/ `prefixed`（0xE4 0xBD …） | 计划「输出格式可选（连续 / 空格分隔 / 0x 前缀）」 |
| D8 | UI 模式页签切换（数值转换 / Hex ↔ 文本）；历史与回放按模式携带各自输入；Ctrl+Enter 主结果 = 数值模式的十进制结果 / Hex 模式的输出文本 | 与 encoding 工具的多状态历史模式一致 |
| D9 | 每输出行携带精确性标注：截断行显示「循环小数 · 截断至 52 位」tag | 验收「循环小数场景给出截断提示」直达 UI |

**验收对齐（单测）：** `19.625 ↔ 10011.101` 双向精确；`E4BDA0E5A5BD → 你好`；奇数长度 / 非法字符（含位置）/ 非 UTF-8 序列报错；`0.1` → 二进制 52 位截断提示；BigInt 大整数 + 小数混合精度；容错剥离空格 / 逗号 / `0x`。

---

### Task 1: 纯函数（TDD）

**Files:** Modify `src/utils/convert/radix.js`（convertRadixFractional / textToHex / hexToText / MAX_FRAC_DIGITS）；Modify `tests/radix.spec.js`

- [ ] Step 1 (RED): 小数精确向量 / 循环截断 / 前缀共存 / 错误定位 + Hex↔文本全用例，确认失败
- [ ] Step 2 (GREEN): 实现至绿；`npm test` 无回归
- [ ] Step 3: 提交 `feat(radix): 小数进制精确转换与 Hex↔文本纯函数`

### Task 2: 工具页 UI（模式页签）

**Files:** Modify `src/tools/radix/index.vue`

- [ ] Step 1: 模式页签 + 数值模式接 convertRadixFractional（截断 tag / b36 行仅整数）+ Hex 模式（方向 seg / 输出格式 seg / 字节数）；历史 / 回放 / 主结果按模式
- [ ] Step 2: `npm run audit`；提交 `feat(radix): 工具页模式页签（小数支持 / Hex↔文本）`

### Task 3: 文档同步 + 全量门禁 + 冒烟

**Files:** `docs/PRD.md`（修订 v1.6 / §4.3.5 增补）、`CHANGELOG.md`（增强段）、`docs/迭代计划.md`（修订 v1.14 / §2 状态「全部完成」/ §4.2 W10 / §10 R2.2 翻转）、`docs/测试清单.md`（§6.6）、`README.md`（行描述）

- [ ] Step 1: 文档修改并提交 `docs: W10 进制增强交付同步（v1.2 需求全部完成）`
- [ ] Step 2: `npm test` + `npm run check` 全绿
- [ ] Step 3: 浏览器冒烟（19.625 双向 / 0.1 截断提示 / E4BDA0E5A5BD→你好 / 奇数长度报错）

---

## Self-Review 记录

1. **验收覆盖**：双向精确 / UTF-8 解码 / 报错含原因 / 截断提示——全部进 Task 1 测试；用例进 `tests/radix.spec.js`（计划原文指定）。
2. **兼容**：`convertRadix` 整数 API 与既有测试不动；工具注册面零改动。
3. **发布衔接**：R2.2 完成后 v1.2 七项需求齐备；发布门槛中「真机走查 / 打 tag / 发布材料定稿」需用户真机与提审动作，代码侧文档已就绪。
