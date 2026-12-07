# 左侧排序块与拖放占位实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. 如用户选择子代理执行，则使用 superpowers:subagent-driven-development。Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将排序入口移到卡片左侧独立排序块，拖动时保留源空白，在目标位置显示等高虚线框并让其他卡片让位。

**Architecture:** 沿用原生拖放，以纯函数统一临时占位位置与最终排序。ProcessList 管理拖动会话、卡片高度、整卡预览和目标命中，CSS 实现左侧排序块与占位；沿用 App 的排序保存流程。

**Tech Stack:** Electron、React 18、TypeScript strict、Vitest Node 环境；不增加依赖。

**Spec:** `docs/superpowers/specs/2026-12-07-process-drag-placeholder-design.md`（用户已确认）。既有排序设计和计划仅作为背景，不重新实施主进程排序功能。

## 全局约束

- 文案、注释和文档使用简体中文，TypeScript 保持严格类型，不引入依赖。
- 仅排序块可发起拖动；点击排序块不改变选中项。
- 原位置保留空白；其他目标位置插入独立等高占位框，列表临时增高；原地目标在源空白内显示框，不重复占位。
- 其他卡片随正常布局让位，不增加逐帧位移动画。
- 不在悬停期间修改 `configs` 或发送排序请求；沿用 `onReorder`、保存锁、错误提示和成功刷新流程。
- 不改变选中项、PID、日志关联、进程生命周期、批量操作和持久化接口。
- 保留现有未提交修改，仅编辑本计划列出的文件；不自动提交、创建工作树或 PR。
- 每项任务开始、红灯、最小实现、必要重构及任务完成均分别按 AGENTS.md 提交证据等待人工确认。无必要重构时明确说明。
- 非预期错误使用 systematic-debugging 定位，提交根因与修复方案确认后修改；预期 TDD 红灯按缺失行为报告。

## 文件职责与执行方式

| 文件 | 操作及职责 |
| --- | --- |
| `src/lib/process-drag.ts` | 新增：占位槽位与最终顺序计算，复用 `moveProcess` |
| `tests/process-drag.test.ts` | 新增：占位槽位、原地目标与无效目标的行为测试 |
| `src/components/ProcessList.tsx` | 修改：左侧排序块、整卡预览、源空白、动态占位、目标命中与清理 |
| `src/styles.css` | 修改：排序块布局、隐藏源内容、虚线框，移除旧插入线和变淡效果 |

建议在当前工作区由当前代理顺序执行两个任务，不创建隔离工作树。当前存在既有未提交排序实现，任务 2 依赖任务 1 的接口，不适合并行修改。执行前重新检查状态，确认没有新的冲突修改。

## 审查重点

1. 占位插入导致命中区域变化时，鼠标静止不能让目标反复跳动（任务 2 的中点、间隙和重复 dragover 验收）。
2. 原生拖放源节点必须保留；隐藏源内容后整卡预览与 dragend 仍正常（任务 2 的预览及取消验收）。
3. 源空白与目标占位同时存在时，向下移动和首尾移动不能产生一项偏移（任务 1 自动测试与任务 2 实际投放）。
4. 拖动中目标或源被删除、保存锁变化时，不得残留占位、滚动或提交非法顺序（任务 1 无效输入与任务 2 配置变动验收）。
5. 鼠标在列表外松开、离开再返回或自动滚动时，目标与资源应正确恢复或清理（任务 2 生命周期验收）。

---

### 任务 1：统一占位槽位与最终顺序计算

**文件：** 新增 `src/lib/process-drag.ts`、`tests/process-drag.test.ts`。不改现有 `moveProcess` 的签名与语义。

**接口：**

```ts
export type DragTarget = { id: string; position: MovePosition }
export type DragPlacement = {
  placeholderIndex: number
  inSourceSlot: boolean
  orderedIds: string[]
}
export function getDragPlacement(
  ids: readonly string[],
  sourceId: string,
  target: DragTarget | null
): DragPlacement | null
```

`placeholderIndex` 是在原始 `configs` 中某项之前插入框的索引，`ids.length` 表示末尾；`inSourceSlot` 为 true 时不插入额外节点，而在源空白内显示框。无目标或源/目标不存在时返回 null。最终顺序由 `moveProcess` 计算，顺序不变时统一归为源槽位。

- [ ] 提交任务 1 的范围与接口供确认，确认后读取 executing-plans 和 test-driven-development；运行 `npm test -- tests/process-order.test.ts` 获取既有移动逻辑基线。
- [ ] 编写表驱动失败测试，以 `[A,B,C]` 检查以下断言：

| 源与目标 | placeholderIndex | inSourceSlot | orderedIds |
| --- | --- | --- | --- |
| C → A 前 | 0 | false | C,A,B |
| A → C 后 | 3 | false | B,C,A |
| B → A 后 | 1 | true | A,B,C |
| A → B 后 | 2 | false | B,A,C |
| B → C 前 | 1 | true | A,B,C |
| C → B 前 | 1 | false | A,C,B |
| B → B 前或后 | 1 | true | A,B,C |

- [ ] 增加断言：目标 null、缺失源、缺失目标、空列表均返回 null；单项自身目标返回源槽位；冻结输入后调用，输入不变且返回顺序为独立数组。
- [ ] 运行 `npm test -- tests/process-drag.test.ts`，预期因新增模块尚不存在失败；提交红灯输出并等待确认。
- [ ] 最小实现 `getDragPlacement`：校验 ID，调用 `moveProcess`；顺序不变时定位源槽位，其余按原数组目标索引和前后位置计算框的插入边界。
- [ ] 运行 `npm test -- tests/process-drag.test.ts tests/process-order.test.ts` 与 `npm run typecheck`，预期退出码 0；提交绿灯证据等待确认。
- [ ] 检查是否需要重构，仅在必要时调整并复跑同组检查，提交任务完成确认。

### 任务 2：左侧排序块、拖动占位与稳定命中

**文件：** 修改 `src/components/ProcessList.tsx`、`src/styles.css`。

**接口：** 消费任务 1 的 `DragTarget`、`getDragPlacement`；ProcessList 对外 Props 和 `onReorder(ids: string[]): void` 不变；内部 `handleDragStart(id: string, event: DragEvent<HTMLSpanElement>): void` 保持明确类型。

- [ ] 提交任务 2 开始确认；确认后使用 orca-cli 技能检查浏览器验证能力，以临时 fixture 和可控 `window.api` 展示列表，不操作用户真实进程或配置。
- [ ] 记录实际界面红灯：当前拖动入口仍位于标题行；拖动时源卡片只是变淡、目标只有插入线，其他卡片未为占位框让位。提交截图或操作证据，等待红灯确认。
- [ ] 若工具无法驱动真实原生拖放，先记录具体限制并提交替代交互验收方案供确认；不得将合成事件或纯函数通过视为原生拖放通过。不新增 DOM 测试依赖或静态源码断言。
- [ ] 将手柄移到卡片左侧，增加右侧内容容器包住现有标题、路径、命令、端口、错误和操作区。左块宽度以 24px 为起点、垂直居中点阵，保留提示、禁用状态、点击阻止冒泡以及不足两项时隐藏入口。
- [ ] 开始拖动时测量整卡高度，并在隐藏源内容前克隆整卡作为临时拖动预览，调用 `dataTransfer.setDragImage`。预览不可交互、不可参与卡片命中；会话结束及卸载时删除。保留源节点挂载，隐藏其全部内容、边框和选中装饰，以固定会话高度保留原空白。
- [ ] 使用 `getDragPlacement` 渲染目标框：非原地框插在 `placeholderIndex` 位置，包含末尾位置；原地框显示在源槽位内部；无目标时只保留源空白。框不可选中、无按钮、对辅助技术隐藏，使用明确的独立 class。
- [ ] CSS 使用正常文档流占位，高度按源卡片测量值并采用 `border-box`；框为强调色虚线和轻微底色。移除旧的 `.drop-before`、`.drop-after` 插入线及 `.drag-source` 变淡规则；源空白不会因 hover 或 selected 重新显露装饰。
- [ ] 统一 dragover 与自动滚动后的目标判断：命中当前占位框时保留目标，命中源空白时回到源槽位；其余以有效卡片中点或间隙边界判断。列表首尾支持插入，预览节点不参与查询。记录当前边界，避免占位把卡片推过指针时来回切换目标。
- [ ] 验证鼠标停在源槽位、目标框、卡片中点和间隙时，多次 dragover 不导致框往返跳动；失败时按调试流程定位后提交修复方案。
- [ ] handleDrop 使用同一 placement 的 orderedIds，只有实际顺序改变才调用 onReorder 一次；不直接改 configs。实时检查源/目标仍存在及保存锁，非法目标不提交；源删除或保存锁生效时清理会话。
- [ ] 统一清理源 ID、目标、测量高度、预览节点和动画帧；drop、dragend、取消、源删除及卸载均清理。离开列表仅清除目标并停止滚动，返回后可继续，源槽位在会话结束前保留。
- [ ] 运行 `npm test -- tests/process-drag.test.ts tests/process-order.test.ts`、`npm run typecheck`、`npm run build`，预期全部退出码 0；执行以下交互矩阵并记录实测结果：

| 场景 | 预期 |
| --- | --- |
| 左侧排序块拖动，标题、正文选择与按钮操作 | 仅排序块发起排序，选中项和进程操作保持正确 |
| 高低不同的卡片上移、下移、相邻及首尾移动 | 整卡预览，源空白，目标等高框，其他卡片让位，最终顺序与框一致 |
| 原地目标及相邻等价目标 | 框与源空白合并，不产生额外占位，不发送排序请求 |
| 重复悬停框内、中点、间隙，含列表滚动后 | 框不反复跳动，可继续移动到新目标 |
| Escape、列表外松开、离开再返回 | 不误保存，临时状态与自动滚动正确清理或恢复 |
| 长列表双向边缘滚动 | 仅进程列表滚动，滚动后目标和保存顺序正确 |
| 拖动中删除源、删除目标、新增卡片 | 无非法提交、残留框或滚动；现有配置保存校验仍有效 |
| 外部文本拖入、保存中再次拖动、单项列表 | 不出现可用排序会话或占位框 |
| 保存成功、保存失败及刷新失败 | 沿用已有列表恢复、锁释放与中文错误提示，选中项、PID 和日志关联保持正确 |

- [ ] 提交最小实现的自动检查与交互证据等待确认；列明未能实际执行的验收项，不将其记为通过。
- [ ] 必要重构后复跑受影响检查与交互场景，提交任务完成确认；无需重构时说明原因。

## 审查、最终验证与收尾

- [ ] 使用 requesting-code-review 审查本次增量，重点检查五项审查重点及是否触及原有未提交修改；提交审查结论供确认。
- [ ] 如有审查意见，使用 receiving-code-review 核实，提交问题与修正方案确认后修改，修改后再次提交证据确认。
- [ ] 使用 verification-before-completion，实际运行 `npm run typecheck`、`npm test`、`npm run build`，记录退出状态与测试数量，并汇总交互验收结果和限制。
- [ ] 提交最终验证结果供人工确认；提交代码、创建 PR、合并等操作均须另行获得明确授权，届时使用 finishing-a-development-branch。

## 计划自查

- 设计中的布局、源空白、等高虚线框、原地合并、整卡预览、自动滚动、生命周期与保存复用已分别落入任务 1 或任务 2。
- 纯函数测试检验槽位和最终顺序；真实界面检验布局、原生预览与命中稳定性，两者不互相代替。
- 新接口命名统一为 DragTarget、DragPlacement、getDragPlacement；外部 Props 和 IPC 不变。
- 审查重点均有对应自动测试或交互验收；已存在的排序实现和既有文档保持原样。
- 当前仅完成实施计划编写与自查，所有测试及实施步骤均待执行。
