# 开发进程管理器

一个 macOS 桌面应用，用来集中管理多个开发项目里长期运行的进程（NestJS 后端、React 开发服务器、Go 网关等），替代在多个终端窗口之间来回切换。

## 界面预览

左侧查看进程状态、PID、CPU / 内存占用和监听端口，右侧实时查看选中进程的彩色日志：

![主界面](docs/screenshots/main.png)

添加进程时配置名称、工作目录、启动命令和环境变量：

![添加进程](docs/screenshots/add-process.png)

## 功能

- 添加进程：填写名称、工作目录、启动命令，保存到列表
- 单个进程启动 / 停止 / 重启，支持一键全部启动 / 停止 / 重启
- 左侧进程列表，右侧实时日志：ANSI 颜色、自动滚动、搜索、清空
- 关闭窗口后常驻菜单栏，菜单栏可快速查看运行数量、全部启动 / 停止
- 退出应用时停止所有进程；下次启动自动恢复上次运行的进程
- 停止进程时按进程组结束整棵进程树，避免残留子进程

## 技术栈

- Electron 33 + React 18 + TypeScript
- electron-vite 构建主进程 / preload / 渲染进程
- 子进程通过登录 shell（`zsh -lic "<command>"`）执行，可使用 nvm、pnpm 等环境
- 日志使用 `ansi_up` 渲染 ANSI 颜色
- 配置保存在 `~/Library/Application Support/dev-process-manager/config.json`

## 开发

```bash
npm install      # 安装依赖（.npmrc 已配置 Electron 镜像）
npm run dev      # 开发模式
npm test         # 单元测试（vitest）
npm run typecheck
npm run build    # 构建到 out/
```

## 打包安装

```bash
npm run dist     # 同时生成 Apple Silicon（arm64）和 Intel（x64）安装包
```

安装包输出到 `release/`：

- `DevProcessManager-<version>-arm64.dmg`：适用于 Apple Silicon（M 系列）芯片
- `DevProcessManager-<version>-x64.dmg`：适用于 Intel 芯片

打开 dmg 把应用拖入「应用程序」。当前未做 Apple 代码签名，首次启动需右键 →「打开」，或执行：

```bash
xattr -dr com.apple.quarantine "/Applications/开发进程管理器.app"
```

## 目录结构

```
electron/           主进程
  main.ts           应用入口、窗口、托盘、自动恢复、退出清理
  process-manager.ts 子进程生命周期与日志缓冲
  config-store.ts   配置读写（原子写入）
  ipc.ts            IPC 通道注册与参数校验
  tray.ts           菜单栏托盘
  preload.ts        contextBridge 暴露 window.api
shared/types.ts     主进程与渲染进程共享类型
src/                渲染进程（React）
  App.tsx           全局状态与布局
  components/       工具栏、进程列表、日志面板、编辑弹窗
  lib/              ANSI 转换、格式化工具
tests/              vitest 单元测试
scripts/            图标生成脚本
docs/superpowers/specs/  设计文档
```

## 已知限制

- 仅支持 macOS（支持 arm64 和 x64）
- 日志仅保存在内存中，每个进程最多 5000 行，重启应用后清空
- 应用不签名，分发到其他机器时需手动解除隔离
