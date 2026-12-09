# AGENTS.md

本文件面向在本仓库工作的 AI 编码代理，说明项目约定与注意事项。

## 开发工作流

- 开发新功能使用 superpowers 工作流，一般按 `brainstorming → writing-plans → executing-plans` 执行；开发完毕后由人类进行代码提交和合并。
- 使用 superpowers 开发工作流时，只有在对话设置中开启了“新建工作树”，或用户在对话中明确要求新建工作树时，才使用 worktree；否则不新建或切换 worktree，直接在当前主工作空间执行。此规则优先于 superpowers 技能中默认创建或使用工作树的要求。
- 技能模板中的自动提交、频繁提交和合并步骤统一改为交由人类操作；设计文档、实施计划和代码均由人类提交和合并。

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
