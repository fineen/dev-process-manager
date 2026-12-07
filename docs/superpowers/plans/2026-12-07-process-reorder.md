# 进程列表拖动排序实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. 如用户选择子代理执行，改用 superpowers:subagent-driven-development。

**Goal:** 使用独立手柄拖动进程列表，保存顺序，并让批量操作使用新顺序。

**Architecture:** 渲染层使用原生拖放计算插入位置，经 `Api.reorder` 提交完整 ID 列表。主进程校验后，由 ConfigStore 串行完成修改与原子写入，成功后刷新列表；保存失败恢复原顺序。

**Tech Stack:** Electron、React 18、TypeScript strict、Vitest；不增加依赖。

**Spec:** `docs/superpowers/specs/2026-12-07-process-reorder-design.md`（用户已于本会话确认）

## 全局约束

- 文案、注释和文档使用简体中文，TypeScript 保持严格类型，不引入依赖。
- 接口修改须同步 `Api`、preload、IPC；渲染层仅通过 `window.api` 保存。
- 数组顺序作为显示和批量操作的依据；沿用已有配置版本，旧文件继续保留其原数组顺序，无需迁移。
- 排序不改变选中项、进程生命周期或日志关联，新增项位于末尾。
- 批量启动只是按新配置顺序发起调用，不增加依赖等待或串行启动保证。
- 每项任务开始前、完成后，以及 TDD 失败测试、最小实现、重构阶段之间，均按 AGENTS.md 提交证据等待人工明确确认。
- 非预期失败先使用 systematic-debugging 定位并提交修复方案，确认后修改；正常 TDD 红灯按预期缺失行为报告。
- 不自动提交、创建工作树或 PR；这些操作分别等待授权。

## 文件职责

| 文件 | 操作与职责 |
| --- | --- |
| `electron/config-store.ts` | 修改：串行配置变更、严格排序保存与失败恢复 |
| `tests/config-store.test.ts` | 修改：排序、重载、失败及相邻写入回归 |
| `shared/types.ts` | 修改：新增 `Api.reorder` |
| `electron/preload.ts` | 修改：排序通道桥接 |
| `electron/ipc.ts` | 修改：排序参数校验、错误返回 |
| `tests/reorder-ipc.test.ts` | 新增：IPC 校验、排序及批量调用顺序 |
| `src/lib/process-order.ts` | 新增：纯函数计算移动后的 ID 顺序 |
| `tests/process-order.test.ts` | 新增：前后插入、边界及原地移动 |
| `src/components/ProcessList.tsx` | 修改：手柄、拖放、提示和局部滚动 |
| `src/App.tsx` | 修改：提交排序、保存锁定和刷新错误处理 |
| `src/styles.css` | 修改：手柄、拖动弱化和插入线 |

## 审查重点

1. 排序写入失败后紧接编辑、新增或运行状态更新，不得丢数据或把失败的排序重新写回（任务 1）。
2. 拖动期间配置增加或删除，旧 ID 集合必须被拒绝并重新加载（任务 2、4）。
3. 向下移动、目标下半区以及原位置投放不产生偏移（任务 3）。
4. 拖动取消、外部文本拖入和离开列表后提示与滚动必须清理（任务 4 人工验收）。
5. 排序已成功但后续刷新失败，不误报排序失败；不能让保存锁永久挂起（任务 4 人工验收）。

## 执行方式与工作区

建议由当前代理在本会话顺序执行，任务之间有接口依赖，无需并行实现。当前工作区已检查无已有修改，本计划只新增文档；建议继续在当前工作区执行，不创建隔离工作树。若用户要求隔离，先使用 using-git-worktrees 提交工作区方案，确认后创建。

每个任务按“确认开始 → 编写并运行失败测试 → 确认红灯 → 最小实现并验证 → 确认绿灯 → 必要重构及复验 → 确认任务完成”推进。无必要重构时明确说明，不为流程制造改动。

### 任务 1：可恢复的排序持久化

**文件：** `electron/config-store.ts`、`tests/config-store.test.ts`。

**接口：** 新增 `ConfigStore.reorderProcesses(ids: string[]): Promise<boolean>`。集合无效返回 `false`，成功返回 `true`，磁盘失败抛出异常；其他公开方法签名保持不变。

- [ ] 确认开始任务 1，读取 test-driven-development 与 executing-plans 技能；运行既有配置测试取得基线。
- [ ] 在现有临时目录测试中添加红灯用例。下列每项均检查实际结果：
  - 添加 A/B/C，执行 `[C,A,B]` 排序后内存与重新加载结果均为 `[C,A,B]`，`order` 为 `[0,1,2]`；环境变量、UI 选中项和运行记录保留；随后新增 D 位于末尾。
  - `[A,A,C]`、遗漏 B、含未知 ID 均返回 `false`，内存和文件内容不变；空列表与单项排序成功。
  - 用 `vi.spyOn` 让一次配置文件 rename 拒绝，排序 Promise 拒绝，内存和重新加载仍为原顺序；恢复写入后再次排序可成功。每个用例恢复 spy。
  - 使用可控 Promise 暂停一次失败写入，同时调用排序后的编辑、新增、`updateUi`、`setRuntime`；释放失败后等待全部操作结束，内存与重载保留原排序及所有后续更新。
- [ ] 运行 `npm test -- tests/config-store.test.ts`，确认失败原因是缺少排序能力，提交红灯证据并等待确认。
- [ ] 最小实现：把配置变更与其写入共同放入串行队列，校验在执行队列任务时读取最新配置，避免旧快照覆盖新修改。队列内部使用不重复入队的原子写入函数；任务失败不能破坏后续队列。
- [ ] 排序任务执行前保存旧数组及旧 `order`，严格检查完整 ID 集合，替换数组并归一化 `order`；写入失败后在队列执行下一变更之前恢复并抛出。现有其他写方法继续保留原先写入失败不抛出的外部行为，旧测试约束其结果。
- [ ] 运行同一组配置测试和 `npm run typecheck`，提交绿灯证据并等待确认；只在需要时整理重复队列代码，复验后提交任务完成确认。

### 任务 2：排序 IPC 与类型桥接

**文件：** `shared/types.ts`、`electron/preload.ts`、`electron/ipc.ts`、`tests/reorder-ipc.test.ts`。

**接口：** `Api.reorder(ids: string[]): Promise<Result>`；通道 `processes:reorder`；调用任务 1 的存储方法。

- [ ] 确认开始任务 2，参照 `tests/link-ipc.test.ts` 使用 Electron mock 捕获 handler。
- [ ] 编写红灯测试：完整 ID 列表调用存储并返回 `{ok:true}`；`null`、字符串、对象、含非字符串数组、重复 ID 均拒绝；存储返回 `false` 时返回“进程列表已变化，请重试”；写入异常返回“保存排序失败，请重试”。拒绝参数不调用存储，排序不调用 manager 启停方法。
- [ ] 添加集成用例：使用真实临时 ConfigStore 与 mock manager，排序后调用 `processes:startAll`、`processes:restartAll`，断言传入的配置 ID 均为新顺序；旧列表在新增或删除后提交被拒绝。
- [ ] 运行 `npm test -- tests/reorder-ipc.test.ts`，确认新通道不存在导致红灯，提交证据并等待确认。
- [ ] 同步增加 Api、preload 与 IPC，实现参数检查及存储异常转换，集合一致性由存储在队列内最终检查。
- [ ] 运行 `npm test -- tests/reorder-ipc.test.ts tests/config-store.test.ts` 与 `npm run typecheck`，提交绿灯；需要重构则复验，等待任务完成确认。

### 任务 3：插入位置计算

**文件：** 新增 `src/lib/process-order.ts`、`tests/process-order.test.ts`。

**接口：** `moveProcess(ids: readonly string[], sourceId: string, targetId: string, position: 'before' | 'after'): string[]`；返回新数组，非法 ID 或原地投放返回内容不变的数组，不修改输入。

- [ ] 确认开始任务 3，编写表驱动红灯测试：`[A,B,C]` 中 C 放 A 前为 `[C,A,B]`，A 放 C 后为 `[B,C,A]`，A 放 B 前不变，C 放 B 后不变；补齐上移、下移、自己投放、空/单项、缺失源或目标以及输入未被修改的断言。
- [ ] 运行 `npm test -- tests/process-order.test.ts`，提交缺少模块的红灯证据，等待确认。
- [ ] 实现纯函数：先校验双方 ID，再移除源项，在剩余数组定位目标并插入；使用新旧数组内容比较判断是否实际变化。
- [ ] 运行 `npm test -- tests/process-order.test.ts` 与 `npm run typecheck`，提交绿灯；必要重构后复验并等待任务完成确认。

### 任务 4：手柄拖放与应用保存流程

**文件：** `src/components/ProcessList.tsx`、`src/App.tsx`、`src/styles.css`；使用任务 2、3 的接口。

**接口：** ProcessList 新增 `reordering: boolean` 与 `onReorder: (ids: string[]) => void`；App 中 `handleReorder(ids: string[]): Promise<void>` 管理单次请求和刷新。

- [ ] 确认开始任务 4。现有 Vitest 使用 Node 环境且无 DOM 测试依赖，因此此任务以实际界面交互复现作为红灯，配合任务 3 自动化测试，不引入模拟 DOM 依赖、不用静态字符串测试代替交互验证。
- [ ] 使用 orca-cli 技能检查可用浏览器/开发入口，以独立测试配置和可控 `window.api` fixture 展示列表，避免操作用户真实进程或配置。先记录当前没有拖动手柄、无法变更顺序的红灯证据，等待确认。若无法提供真实拖放输入，先说明限制并确认替代验收方式，不将未执行项记为通过。
- [ ] ProcessItem 标题加入独立 `draggable` 手柄，中文 title/aria-label 为“拖动排序”；阻止手柄 click 冒泡。保存期间禁用拖动，单项或空列表不显示可用拖动入口。
- [ ] ProcessList 保存源 ID 与目标插入边界；使用专用 dataTransfer 类型并仅接受本列表内部拖动。根据卡片中点计算 before/after，在 drop 时调用 `moveProcess`；仅顺序有变化时调用 `onReorder`。
- [ ] 在 dragend、有效 drop、离开列表和卸载时清除指示；退出列表停止滚动，重新进入可继续投放。仅列表内部接受 drop，外部松开不提交。
- [ ] 使用 requestAnimationFrame 驱动列表边缘滚动：边缘区 32px，每帧最多 8px，只更新列表 scrollTop；拖动结束、离开或卸载取消动画，滚动时按指针位置更新插入边界。
- [ ] App 使用 ref 立即锁定重复提交，并用 state 传递保存状态；请求期间不预先修改 configs。成功后刷新；失败显示 IPC 中文错误并刷新最新配置；异常使用“保存排序失败，请重试”；已成功但刷新失败使用“排序已保存，刷新列表失败，请重试”。finally 解除锁定，刷新不改变有效的 selectedId。
- [ ] 添加抓取光标、源卡片弱化和不引发布局跳动的插入线样式；保留原卡片文本与按钮操作。
- [ ] 实际界面验收：首尾与相邻上下移动、原位置无请求、运行中移动后 PID/选中/日志保留、保存阻止重复拖动、重启或重新读取后顺序保留、新增末尾、长列表双向滚动、Escape/外部松开/外部文本拖入无保存、按钮菜单及文本选择正常。
- [ ] 使用 fixture 分别返回保存失败、列表集合变化、请求异常及成功后刷新失败，确认提示、列表和锁定恢复；为实际界面结果保存截图或操作记录。
- [ ] 运行 `npm run typecheck`、`npm test`、`npm run build`，提交自动检查与交互验收证据；等待最小实现确认，必要重构后复验并等待任务完成确认。

## 整体审查与最终验收

- [ ] 使用 requesting-code-review 提交整体差异审查，重点检查队列失败恢复、IPC 集合校验、拖动生命周期、选中项以及保存/刷新竞态。
- [ ] 提交审查结论等待确认；如有意见，使用 receiving-code-review 核实并提交修改方案，确认后修正并再次确认结果。
- [ ] 使用 verification-before-completion，实际运行 `npm run typecheck`、`npm test`、`npm run build` 并记录退出状态和测试数量；汇总人工验收实测结果与限制。
- [ ] 提交最终验证结果等待人工确认。只有获得对应明确授权后，才进行提交代码、创建 PR 或其他集成操作；收尾时使用 finishing-a-development-branch。

## 计划自查

- 已覆盖设计中的持久化、旧配置兼容、拖动取消、滚动、保存中锁定、错误反馈、批量顺序与新增末尾。
- 任务接口统一为 `reorderProcesses` → `Api.reorder` → `onReorder`，移动纯函数独立验证。
- 五项审查重点分别落入任务 1–4 的自动测试或真实界面验收。
- 计划中自动检查、截图及手工验收均为待执行项，不代表已经通过。
