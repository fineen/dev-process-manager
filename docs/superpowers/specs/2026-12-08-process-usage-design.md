# 进程卡片显示 CPU 与 RSS 用量 — 设计

日期：2026-12-08
状态：已确认（用户确认于 2026-12-08，内存展示文案为 "RSS: xx MB"）

## 意图

进程列表中每个运行中的进程卡片显示 CPU 与内存用量，约每 10 秒刷新一次；展示位置与 PID、端口一致，放在同一行，使用同款 chip 样式。

## 目标 / 非目标

- 目标：运行中进程可见 `CPU: x.x%` 与 `RSS: xx MB` chip；停止后不显示。
- 非目标：历史用量曲线、按进程（而非进程组）细分、可配置刷新间隔、跨平台（本应用仅 macOS）。

## 统计口径

**整个进程组**（shell 及其子进程）聚合：与端口扫描使用 pgid 的口径一致。原因：命令经 `/bin/zsh -lic` 启动，实际工作负载在子进程上，只统计 shell 主进程数值无意义。

## 方案对比

1. **主进程一次全量 `ps` 采样（选定）**：每 10 秒用一次 `ps -axo pgid=,pcpu=,rss=`，按 pgid 聚合。一次 spawn 覆盖所有运行中进程，开销最小。
2. 每进程单独 `ps -g <pgid>`：实现略简单，但运行 N 个进程就 spawn N 个子进程，开销更大，否决。
3. Electron `app.getAppMetrics()`：只能统计 Electron 自身进程，不适用于子进程，否决。

## 设计

### 类型（shared/types.ts）

`RuntimeState` 增加：

- `cpu?: number` — 进程组 CPU 百分比之和。
- `mem?: number` — 进程组 RSS 字节数之和。

进程退出/停止时 state 会被整体重置（不含 cpu/mem），chip 自然消失，无需额外清理。

### 主进程（electron/process-manager.ts）

- 新增独立采样定时器（`USAGE_MS = 10000`），与 2 秒端口扫描定时器分开，避免相互拖慢；仅在存在运行中进程时启动，全部停止后自停。
- 每轮对全部运行中进程只用一次 `ps -axo pgid=,pcpu=,rss=`（macOS 下 rss 单位为 KB），解析输出按 pgid 聚合：cpu 求和、rss×1024 求和。
- 解析函数（如 `parseUsage(output): Map<number, {cpu, rssBytes}>`）独立导出，便于单测。
- 仅在数值变化时写入 state 并 `emitState`，减少无谓刷新。

### 渲染（src/components/ProcessList.tsx、src/lib/format.ts）

- 在现有 `.process-ports` 行内追加两个 chip，复用 `port-chip` 样式：
  - `CPU: 3.2%`（保留一位小数）
  - `RSS: 45 MB`（≥1024 MB 时显示为 GB，如 `RSS: 1.5 GB`；文案使用 "RSS"）
- 仅在运行中且有采样数据时显示。
- `format.ts` 新增格式化函数（如 `formatMemory`），供 chip 使用。

### 样式

`port-chip` 已有样式直接复用，预计无需新增 CSS；若长度导致换行问题再微调。

## 测试

- ps 输出解析与按 pgid 聚合的单元测试（tests/ 下新增或并入现有测试文件）。
- `formatMemory` 格式化单元测试。
- 主进程逻辑改动需通过 `npm run typecheck` 与 `npm test`。

## 留给实现者的决定

- 解析函数放置与命名、测试文件归并方式、ps 输出边界情况（如负值/空行）的容错处理。
