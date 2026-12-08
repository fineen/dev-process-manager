# 进程卡片显示 CPU 与 RSS 用量 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 运行中进程卡片每 10 秒显示进程组的 CPU 百分比与 RSS 内存，与 PID/端口 chip 同行同款样式。

**Architecture:** 主进程新增独立 10 秒采样定时器，一次 `ps -axo pgid=,pcpu=,rss=` 按 pgid 聚合所有运行中进程组的用量，结果写入 `RuntimeState.cpu/mem` 并经既有 `state` 事件推送；渲染层在现有 `.process-ports` 行追加两个 `port-chip`。

**Tech Stack:** Electron 主进程（child_process.execFile）、React + TypeScript、vitest。

**Spec:** `docs/superpowers/specs/2026-12-08-process-usage-design.md`

## Global Constraints

- 注释、测试名、界面文案使用简体中文；chip 文案固定为 `CPU: x.x%` 与 `RSS: <n> MB/KB/GB`。
- TypeScript strict，事件回调参数显式标注类型。
- 不引入新依赖；渲染进程不直接使用 Node API。
- RSS 单位换算：ps 输出为 KB，内部统一为字节。
- 改动后 `npm run typecheck` 与 `npm test` 必须全部通过。

## Review Focus

- ps 输出列间多空格/空行/非数字行：解析需容错跳过，不得抛错（Task 2 单测覆盖）。
- 同一 pgid 多行（shell + 子进程）：cpu 与 rss 必须求和而非覆盖（Task 2 单测覆盖）。
- 进程退出后残留旧用量：退出时 state 整体重置（无 cpu/mem 字段），chip 自然消失；实现不得在退出路径上保留 cpu/mem（Task 2 实现约定，测试断言退出后 state 无 cpu）。
- 内存为 0 字节：显示 `RSS: 0 KB` 而非 `0 MB` 或 NaN（Task 1 单测覆盖）。
- `starting` 状态（尚未采到样）：chip 不显示（cpu/mem 为 undefined，Task 3 的渲染条件天然满足，不单独测试）。

---

### Task 1: 类型字段与内存格式化

**Files:**
- Modify: `shared/types.ts`（`RuntimeState`）
- Modify: `src/lib/format.ts`
- Create: `tests/process-usage.test.ts`

**Interfaces:**
- Consumes: 无。
- Produces: `RuntimeState.cpu?: number`（百分比）、`RuntimeState.mem?: number`（字节）；`formatMemory(bytes: number): string`（`src/lib/format.ts` 导出，Task 3 使用）。

- [ ] **Step 1: 在 `tests/process-usage.test.ts` 写失败测试**

```ts
import { describe, expect, it } from 'vitest'
import { formatMemory } from '../src/lib/format'

describe('formatMemory', () => {
  it('0 字节显示为 0 KB', () => {
    expect(formatMemory(0)).toBe('0 KB')
  })
  it('不足 1 MB 显示为 KB', () => {
    expect(formatMemory(512 * 1024)).toBe('512 KB')
  })
  it('MB 区间四舍五入为整数 MB', () => {
    expect(formatMemory(45 * 1024 * 1024)).toBe('45 MB')
  })
  it('达到 1024 MB 起显示为 GB（一位小数）', () => {
    expect(formatMemory(1.5 * 1024 * 1024 * 1024)).toBe('1.5 GB')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/process-usage.test.ts`
Expected: FAIL，`formatMemory` 未导出。

- [ ] **Step 3: 实现**

- `shared/types.ts`：`RuntimeState` 增加 `cpu?: number` 与 `mem?: number`（附简体中文注释：cpu 为进程组百分比之和，mem 为进程组 RSS 字节之和）。
- `src/lib/format.ts`：实现 `formatMemory`——不足 1 MB 用 `Math.round(bytes / 1024)` KB；1024 MB 起用 `(mb / 1024).toFixed(1)` GB；否则 `Math.round(mb)` MB。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run tests/process-usage.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add shared/types.ts src/lib/format.ts tests/process-usage.test.ts
git commit -m "feat: 增加 CPU/RSS 类型字段与内存格式化"
```

### Task 2: 主进程按进程组采样 CPU 与 RSS

**Files:**
- Modify: `electron/process-manager.ts`
- Modify: `tests/process-usage.test.ts`
- Modify: `tests/process-manager.test.ts`（若其以不同构造参数创建实例，保持兼容即可，本任务默认不改它）

**Interfaces:**
- Consumes: Task 1 的 `RuntimeState.cpu/mem`。
- Produces:
  - `parseUsage(output: string): Map<number, { cpu: number; rssBytes: number }>`（`electron/process-manager.ts` 导出；键为 pgid，cpu 为百分比之和，rssBytes 为字节之和）。
  - `ProcessManager` 构造签名变为 `constructor(shell?: Shell, usageMs?: number)`（默认 `usageMs = USAGE_MS = 10000`），测试用第二个参数缩短采样间隔。
  - `scanUsage` 采样行为：每 `usageMs` 毫秒对运行中且已知 pid 的进程组，用一次 `execFile('/bin/ps', ['-axo', 'pgid=,pcpu=,rss='], { timeout: 2000 })`，把 `state.cpu` 与 `state.mem`（字节数）写入对应进程 state 并 emitState；与上次值相同则不推送。定时器仅在有运行中子进程时启动（`ensureUsageTimer`，与 `ensurePortTimer` 同模式），全部退出后自停（`stopUsageTimerIfIdle`，与 `stopPortTimerIfIdle` 同模式），`dispose` 一并清理。

- [ ] **Step 1: 在 `tests/process-usage.test.ts` 追加失败测试**

```ts
import { parseUsage, ProcessManager } from '../electron/process-manager'

describe('parseUsage', () => {
  it('解析 ps 输出并按 pgid 聚合（rss 单位 KB 转字节）', () => {
    const output = '  100   1.5   1024\n  100   0.5   2048\n  200   3.0  65536\n'
    const map = parseUsage(output)
    expect(map.get(100)).toEqual({ cpu: 2, rssBytes: 3 * 1024 * 1024 })
    expect(map.get(200)).toEqual({ cpu: 3, rssBytes: 64 * 1024 * 1024 })
  })
  it('跳过空行与非数字行', () => {
    const output = '\n  abc   1.0   1024\n  300   x   1024\n  301   2.0\n'
    const map = parseUsage(output)
    expect(map.size).toBe(1)
    expect(map.get(301)?.cpu).toBe(0)
    expect(map.get(301)?.rssBytes).toBe(0)
  })
  it('空输出返回空 Map', () => {
    expect(parseUsage('').size).toBe(0)
  })
})

describe('进程组用量采样', () => {
  it('运行中的进程会在采样后带上 cpu 与 mem（字节）', async () => {
    // 参照 tests/process-manager.test.ts 现有写法：/bin/sh -c 测试 shell、轮询等待
    const shell = { path: '/bin/sh', args: (command: string) => ['-c', command] }
    const manager = new ProcessManager(shell, 200)
    const config = { id: 'usage-test', name: 'usage-test', cwd: '临时目录路径', command: 'sleep 30', createdAt: Date.now(), order: 0 }
    manager.start(config)
    try {
      await waitFor(() => manager.getState('usage-test').mem !== undefined && manager.getState('usage-test').mem! > 0)
      const state = manager.getState('usage-test')
      expect(state.cpu).toBeDefined()
      expect(state.cpu).toBeGreaterThanOrEqual(0)
      expect(state.mem).toBeGreaterThan(0)
    } finally {
      await manager.dispose()
    }
  })

  it('进程退出后 state 不再携带 cpu/mem', async () => {
    const shell = { path: '/bin/sh', args: (command: string) => ['-c', command] }
    const manager = new ProcessManager(shell, 200)
    const config = { id: 'usage-exit', name: 'usage-exit', cwd: '临时目录路径', command: 'exit 0', createdAt: Date.now(), order: 0 }
    manager.start(config)
    try {
      await waitFor(() => manager.getState('usage-exit').status === 'stopped')
      expect(manager.getState('usage-exit').cpu).toBeUndefined()
      expect(manager.getState('usage-exit').mem).toBeUndefined()
    } finally {
      await manager.dispose()
    }
  })
})
```

`waitFor` 按 `tests/process-manager.test.ts` 现有轮询辅助的写法复用或照搬；`临时目录路径` 用该测试文件中已有的临时目录方式（如 `os.tmpdir()` 下的新建目录）。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/process-usage.test.ts`
Expected: FAIL，`parseUsage` 未导出。

- [ ] **Step 3: 实现**

`electron/process-manager.ts`：
- 常量 `const USAGE_MS = 10000`；成员 `usageTimer`、`samplingUsage`。
- 导出 `parseUsage`：逐行 split，`trim().split(/\s+/)` 后要求至少 3 列；pgid 取第 1 列须为正整数，否则整行跳过；cpu 用 `Number.parseFloat`（非法按 0），rss KB 用 `Number.parseInt`（非法按 0）乘 1024；按 pgid 累加。
- `spawn` 回调里与 `ensurePortTimer()` 并列调用 `ensureUsageTimer()`；`child.on('error')` 与 `child.on('exit')` 里与 `stopPortTimerIfIdle()` 并列调用 `stopUsageTimerIfIdle()`；`dispose` 清理 `usageTimer`。
- `scanUsage`：仿 `scanPorts` 的 `samplingUsage` 防重入；targets 过滤条件同 `scanPorts`；一次 ps 调用，`parseUsage` 后对每个 target 取 `map.get(pid)`（缺省 `{ cpu: 0, rssBytes: 0 }`），与 `managed.state.cpu / state.mem` 比较，不同则写入并 `emitState(id)`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run tests/process-usage.test.ts`
Expected: PASS。

- [ ] **Step 5: 跑全量检查**

Run: `npm run typecheck && npm test`
Expected: 全部通过。

- [ ] **Step 6: 提交**

```bash
git add electron/process-manager.ts tests/process-usage.test.ts
git commit -m "feat: 主进程按进程组采样 CPU 与 RSS 用量"
```

### Task 3: 渲染进程卡片追加 CPU/RSS chip

**Files:**
- Modify: `src/components/ProcessList.tsx`
- Modify: `src/components/ProcessList.tsx` 的 chip 条件处（约 94 行）

**Interfaces:**
- Consumes: Task 1 的 `formatMemory` 与 `RuntimeState.cpu/mem`；Task 2 产生的 state 数据。

- [ ] **Step 1: 修改 `ProcessList.tsx`**

- 从 `../lib/format` 导入 `formatMemory`。
- `.process-ports` 行的显示条件扩为：`state.pid !== undefined || (state.ports?.length ?? 0) > 0 || state.cpu !== undefined || state.mem !== undefined`。
- 在 PID chip 之后、端口 chip 之前追加：

```tsx
{state.cpu !== undefined && (
  <span className="port-chip" title="进程组 CPU 用量">
    CPU: {state.cpu.toFixed(1)}%
  </span>
)}
{state.mem !== undefined && (
  <span className="port-chip" title="进程组内存用量（RSS）">
    RSS: {formatMemory(state.mem)}
  </span>
)}
```

- [ ] **Step 2: 跑全量检查**

Run: `npm run typecheck && npm test`
Expected: 全部通过。

- [ ] **Step 3: 手工确认（可选但建议）**

Run: `npm run dev`，启动任一进程，观察 chip 每 10 秒刷新、停止后消失。

- [ ] **Step 4: 提交**

```bash
git add src/components/ProcessList.tsx
git commit -m "feat: 进程卡片显示 CPU 与 RSS 用量"
```
