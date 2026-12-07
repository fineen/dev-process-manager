# AGENTS.md

本文件面向在本仓库工作的 AI 编码代理，说明项目约定与注意事项。

## Superpowers 开发流程

在本仓库开展开发工作时，必须遵循 Superpowers 开发流程，并按任务类型读取、使用对应技能：

- 开始任务前先使用 `superpowers:using-superpowers`，识别适用技能；以当前环境中的 `SKILL.md` 为准，不凭记忆跳过流程。
- 新功能或行为变更先使用 `superpowers:brainstorming` 明确需求与设计；多步骤任务使用 `superpowers:writing-plans` 制定可执行计划，再按计划实施。
- 功能开发与缺陷修复使用 `superpowers:test-driven-development`，先编写并验证失败测试，再实现并重构；遇到错误或测试失败时，先使用 `superpowers:systematic-debugging` 定位根因。
- 需要隔离开发时使用 `superpowers:using-git-worktrees`；执行计划时按实际条件使用 `superpowers:executing-plans` 或 `superpowers:subagent-driven-development`。
- 完成实现后使用 `superpowers:requesting-code-review`；处理审查意见时使用 `superpowers:receiving-code-review`，先核实问题再修改。
- 宣告完成、提交或创建 PR 前，使用 `superpowers:verification-before-completion`，实际运行本文件要求的检查并确认结果；需要收尾集成时使用 `superpowers:finishing-a-development-branch`。

### 各节点人工确认

Superpowers 开发流程中的每个节点都必须经人工明确确认后，才能进入下一节点，不得连续自动推进：

- 技能识别完成后，说明适用流程与节点，等待人工确认。
- 需求澄清、方案选择、设计文档分别提交人工确认；设计未经确认，不得编写实现代码。
- 实施计划制定后，提交任务拆分、执行方式与验证方案，等待人工确认后开始执行。
- 创建隔离工作区前，提交工作区方案供人工确认；每个实施任务开始前及完成后，均须人工确认。
- TDD 的失败测试、最小实现、重构各阶段完成后，提交测试证据或改动结果，等待人工确认后进入下一阶段。
- 遇到错误或测试失败时，先定位根因，将根因与修复方案提交人工确认后再修改；修复结果也须人工确认。
- 代码审查完成后，提交审查结论；存在审查意见时，先提交核实结果与修改方案，经人工确认后修改，并在修改完成后再次确认。
- 最终验证完成后，提交实际检查结果供人工确认；提交代码、创建 PR、合并或其他收尾集成操作，须分别获得人工明确确认后执行。

每次请求确认时，应展示当前节点的具体产物、验证证据及下一步操作，并暂停依赖该确认的后续工作。用户未回复、等待超时、先前对其他节点的确认，以及最初提出开发需求，均不得视为当前节点已获确认。用户明确要求跳过或合并特定确认节点时，仅在其指定范围内执行。

Superpowers 流程与本文件中的架构、中文文案及测试要求共同适用。若所需技能不可用，应明确说明限制，不得声称已执行该技能。

## 项目概览

macOS 开发进程管理器（Electron + React + TypeScript + electron-vite）。主进程负责子进程生命周期、日志缓冲、配置持久化、托盘；渲染进程负责界面。

## 常用命令

```bash
npm install
npm run dev        # electron-vite dev，启动 GUI
npm test           # vitest run
npm run typecheck  # tsc --noEmit，提交前必须通过
npm run build      # electron-vite build
npm run dist       # 生成 dmg（icons + build + electron-builder）
```

修改代码后至少运行 `npm run typecheck` 与 `npm test`；涉及主进程逻辑时两者都要跑。

## 架构要点

- `electron/process-manager.ts`：`spawn` 以 `detached: true` 启动，子进程即进程组组长，停止时用 `process.kill(-pid, signal)` 结束整组；SIGTERM 后 5 秒升级 SIGKILL。日志用 `StringDecoder` 按 UTF-8 解码，环形缓冲 5000 行，每 100ms 批量通过 `logs` 事件推送。
- `electron/config-store.ts`：内存持有 `Settings`，写入串行队列 + 临时文件 rename 原子落盘。配置损坏时备份为 `.bak` 并重置。
- `electron/main.ts`：单实例锁；关窗口只隐藏；`before-quit` 先记录运行状态并 `stopAll` 再退出；启动时清理上次残留进程组（用 `ps` 校验命令行前缀，避免误杀 PID 复用）。
- `electron/ipc.ts`：所有 IPC 通道集中注册，写入类操作校验名称、目录存在性与命令非空。
- `shared/types.ts`：主进程与渲染进程共享的类型，改接口时同步 `Api`、preload、ipc 三处。
- 渲染进程通过 `window.api`（preload 暴露）调用主进程，禁止在渲染进程直接使用 Node API。

## 约定

- 代码注释、界面文案、文档统一使用简体中文。
- TypeScript 开启 strict，避免隐式 any；事件回调参数显式标注类型。
- 不要引入新依赖，除非确实必要；渲染层保持轻量。
- 日志行原样保存 ANSI 转义序列，渲染时再转换；搜索模式下用纯文本匹配。
- 进程状态：`stopped | starting | running | stopping | crashed`；非主动停止且退出码非 0 记为 `crashed`。

## 测试

- `tests/process-manager.test.ts` 使用 `/bin/sh -c` 作为测试 shell，覆盖启动/日志/停止、异常退出、目录不存在、环形缓冲、`\r` 覆盖行。
- `tests/config-store.test.ts` 覆盖保存重载、更新删除、损坏回退。
- 测试进程会真实启动子进程，断言时使用轮询等待（`waitFor`），避免依赖固定延时。

## 打包

- `electron-builder.yml` 配置 appId、dmg（arm64）、托盘图标资源；未配置代码签名，属预期行为。
- 图标由 `scripts/generate-icons.mjs` 生成，不要手工替换 `build/` 下的产物，改脚本后运行 `npm run icons`。
- `.npmrc` 已配置 Electron 镜像，CI 或新环境安装依赖无需额外环境变量。
