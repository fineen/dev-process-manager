# 开发进程管理器 — 设计文档

日期：2026-12-04
状态：已确认，进入实现

## 1. 目标

在 macOS 上用一个桌面应用管理多个开发项目的长期运行进程（NestJS 后端、React 开发服务器、Go 网关等），替代"开一堆终端、挨个 cd 再执行命令"的方式。

必须解决：

- 保存进程配置（名称、工作目录、命令），随时添加/编辑/删除。
- 单个进程的启动、停止、重启，以及全部启动/停止/重启。
- 左侧进程列表，右侧单一日志区跟随选中进程，自动滚动到最新，支持搜索。
- 应用关闭窗口后常驻菜单栏，进程继续运行。
- 应用重启后自动恢复上次仍在运行的进程。

非目标（v1 不做）：

- 交互式终端输入（不支持在日志区敲命令）。
- 远程/多机管理、进程分组、定时任务、崩溃自动重启。
- 代码签名与公证。

## 2. 技术选型

| 项 | 选择 | 理由 |
| --- | --- | --- |
| 壳 | Electron | Node 直接管理子进程，生态成熟，打包 dmg 简单 |
| 前端 | React + TypeScript + Vite（electron-vite） | 开发体验好，主/预加载/渲染三端统一构建 |
| 进程执行 | `zsh -lic "<command>"` | 自动加载 nvm / pnpm / homebrew 环境 |
| 输出捕获 | `spawn` 管道 + `FORCE_COLOR=1` + ANSI 渲染 | 无原生依赖，保留日志颜色 |
| 日志存储 | 主进程内存环形缓冲（每进程 5000 行） | 简单，重启即清空 |
| 配置存储 | `userData/config.json` 原子写入 | 无需数据库 |
| 打包 | electron-builder，dmg，arm64 | 本机为 Apple Silicon |

## 3. 架构

```
Electron Main
├── ProcessManager      纯 Node：spawn / 状态机 / 杀进程树 / 环形日志缓冲
├── ConfigStore         config.json 读写（临时文件 + rename）
├── TrayManager         菜单栏：显示窗口 / 全部启动 / 全部停止 / 退出
├── WindowManager       关窗隐藏；Cmd+Q 退出前停止全部进程
└── ipc.ts              IPC 契约

Renderer（React）
├── ProcessList / ProcessItem   列表、状态、条目内启停
├── LogPanel                    日志、ANSI 上色、自动滚动、搜索
├── ProcessDialog               添加/编辑（名称、目录、命令）
└── Toolbar                     添加 / 全部启停 / 全部重启
```

`ProcessManager` 不依赖 Electron，可用 vitest 单独测试。

## 4. 数据模型

```ts
type ProcessConfig = {
  id: string
  name: string
  cwd: string
  command: string
  createdAt: number
  order: number
}

type RuntimeStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'crashed'

type RuntimeState = {
  status: RuntimeStatus
  pid?: number
  startedAt?: number
  exitCode?: number
  error?: string
}

type Settings = {
  version: 1
  processes: ProcessConfig[]
  lastRunningIds: string[]
  ui: { selectedId?: string; autoScroll: boolean }
}
```

运行状态只在内存；`lastRunningIds` 在启动/停止时更新并落盘，用于自动恢复。

## 5. 进程生命周期

- **启动**：先校验 `cwd` 存在，再 `spawn('/bin/zsh', ['-lic', command], { cwd, detached: true, env: { ...process.env, FORCE_COLOR: '1', TERM: 'xterm-256color' } })`。
- **进程组**：`detached: true` 使 shell 成为新进程组组长，pgid = child.pid。
- **停止**：`process.kill(-pid, 'SIGTERM')` 杀整组；5 秒未退出则 `SIGKILL`。停止期间状态为 `stopping`。
- **重启**：等待停止完成后再启动。
- **异常退出**：非主动停止且退出码非 0 → `crashed`，保留退出码与日志；退出码 0 → `stopped`。
- **重复启动**：已在运行则忽略。
- **删除**：运行中先停止再删除配置。
- **退出应用**：记录仍在运行的 id 到 `lastRunningIds`，停止全部进程后退出；超过 5 秒强制退出。
- **自动恢复**：应用就绪后，按 `lastRunningIds` 顺序启动仍存在的配置。
- **残留清理**：启动时读取上次记录的 pgid，若进程仍存活且命令行匹配，则杀掉，避免应用被强杀后留下孤儿进程。

## 6. 日志管线

1. stdout/stderr 按块解码，按 `\n` 分行；`\r` 视为覆盖当前未完成行（进度条场景）。
2. 每行追加进该进程的环形缓冲，超过 5000 行丢弃最旧行。
3. 主进程每 100ms 批量通过 IPC 推送新增行，避免逐行 IPC。
4. 渲染层维护镜像缓冲，用 `ansi_up` 把 ANSI 转成 HTML，按行 memo 渲染；DOM 最多渲染最近 2000 行。
5. 自动滚动：新行到达且开关打开时滚到底部；用户向上滚动时暂停自动滚动，滚回底部恢复。
6. 搜索：在当前缓冲内过滤，匹配文本高亮；搜索状态下不自动滚动。
7. 清空：同时清空主进程与渲染层缓冲。

## 7. 界面

- 顶部工具栏：应用名、添加进程、全部启动、全部停止、全部重启。
- 左侧列表：名称、目录（截断）、命令、状态点、运行时长；条目内提供停止/重启/更多（编辑、删除）。
- 右侧：当前进程标题栏 + 停止/重启/清空；深色日志区；底部自动滚动开关、搜索框、行数统计。
- 添加/编辑对话框：名称、工作目录（可选目录按钮 + 手动输入）、命令；必填校验，目录不存在即时提示。
- 菜单栏：显示主窗口、全部启动、全部停止、退出。关窗只隐藏。
- 空状态：无进程时提示"添加第一个进程"。

## 8. IPC 契约

`invoke`：

- `processes:list` → `{ configs, states }`
- `processes:create` / `processes:update` / `processes:delete`
- `processes:start` / `processes:stop` / `processes:restart` / `processes:startAll` / `processes:stopAll` / `processes:restartAll`
- `logs:get(id)` / `logs:clear(id)`
- `settings:update(ui)`

`send`（主 → 渲染）：

- `process:state` → `{ id, state }`
- `process:logs` → `{ id, lines }`

所有写操作返回 `{ ok: true } | { ok: false, error: string }`。

## 9. 错误处理

- 目录不存在 / 命令为空：表单校验拦截；启动时再次校验，失败写入 `state.error` 并在列表条目与日志区显示。
- 配置文件损坏：备份为 `config.json.bak`，使用默认配置并在界面提示。
- spawn 失败：状态置 `crashed`，错误信息进入日志缓冲。
- IPC 调用异常：渲染层显示顶部错误条，3 秒自动消失。

## 10. 测试

- vitest 单测 `ProcessManager`：启动/停止/重启、非零退出变 `crashed`、环形缓冲上限、`\r` 进度条合并、整组杀进程。
- vitest 单测 `ConfigStore`：读写、原子写入、损坏配置回退。
- 手工验收：添加 `node -e "setInterval(() => console.log(Date.now()), 500)"`，验证启停、日志滚动、搜索、全部操作、关窗常驻、重启应用恢复。

## 11. 打包

- `electron-builder` 输出 dmg，`arm64`，productName `开发进程管理器`。
- 未签名：首次打开需右键 → 打开，文档中说明。
- 图标：脚本生成 `build/icon.png`（1024）与 `build/trayTemplate.png`（32，模板图）。

## 12. 已知限制

- 不支持交互式输入，仅展示输出。
- 日志不落盘，重启应用后清空。
- 子进程依赖登录 shell 初始化，启动比直接 spawn 慢约数百毫秒。
