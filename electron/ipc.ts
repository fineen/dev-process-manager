import { dialog, ipcMain, shell, type BrowserWindow } from 'electron'
import { statSync } from 'node:fs'
import { validateEnvironment } from '../shared/environment'
import type { ProcessInput, Result, Settings } from '../shared/types'
import type { ConfigStore } from './config-store'
import { listOpenWithApps, openWithApp } from './open-with'
import type { ProcessManager } from './process-manager'

type Deps = {
  manager: ProcessManager
  store: ConfigStore
  getWindow: () => BrowserWindow | null
}

function fail(error: string): Result {
  return { ok: false, error }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function validate(input: ProcessInput | undefined): string | null {
  if (!input) return '参数无效'
  if (!input.name?.trim()) return '请填写进程名称'
  if (!input.cwd?.trim()) return '请选择工作目录'
  if (!input.command?.trim()) return '请填写启动命令'
  const envError = validateEnvironment(input.env)
  if (envError) return envError
  try {
    if (!statSync(input.cwd.trim()).isDirectory()) return '工作目录不是文件夹'
  } catch {
    return `工作目录不存在：${input.cwd.trim()}`
  }
  return null
}

export function registerIpc({ manager, store, getWindow }: Deps): void {
  ipcMain.handle('processes:list', () => {
    const settings = store.get()
    return {
      configs: settings.processes,
      states: manager.getStates(),
      ui: settings.ui,
      warning: store.getWarning()
    }
  })

  ipcMain.handle('processes:create', async (_event, input: ProcessInput): Promise<Result> => {
    const error = validate(input)
    if (error) return fail(error)
    await store.addProcess(input)
    return { ok: true }
  })

  ipcMain.handle('processes:update', async (_event, id: string, input: ProcessInput): Promise<Result> => {
    const error = validate(input)
    if (error) return fail(error)
    const updated = await store.updateProcess(id, input)
    if (!updated) return fail('进程不存在')
    return { ok: true }
  })

  ipcMain.handle('processes:delete', async (_event, id: string): Promise<Result> => {
    await manager.stop(id)
    const removed = await store.removeProcess(id)
    if (!removed) return fail('进程不存在')
    return { ok: true }
  })

  ipcMain.handle('processes:reorder', async (_event, ids: unknown): Promise<Result> => {
    if (!isStringArray(ids) || new Set(ids).size !== ids.length) return fail('参数无效')
    try {
      const saved = await store.reorderProcesses(ids)
      if (!saved) return fail('进程列表已变化，请重试')
      return { ok: true }
    } catch {
      return fail('保存排序失败，请重试')
    }
  })

  ipcMain.handle('processes:start', async (_event, id: string): Promise<Result> => {
    const config = store.findProcess(id)
    if (!config) return fail('进程不存在')
    return manager.start(config)
  })

  ipcMain.handle('processes:stop', async (_event, id: string): Promise<Result> => {
    return manager.stop(id)
  })

  ipcMain.handle('processes:restart', async (_event, id: string): Promise<Result> => {
    const config = store.findProcess(id)
    if (!config) return fail('进程不存在')
    return manager.restart(config)
  })

  ipcMain.handle('processes:startAll', async (): Promise<Result> => {
    return manager.startAll(store.get().processes)
  })

  ipcMain.handle('processes:stopAll', async (): Promise<Result> => {
    return manager.stopAll()
  })

  ipcMain.handle('processes:restartAll', async (): Promise<Result> => {
    return manager.restartAll(store.get().processes)
  })

  ipcMain.handle('logs:get', (_event, id: string): string[] => {
    return manager.getLogs(id)
  })

  ipcMain.handle('logs:clear', (_event, id: string): void => {
    manager.clearLogs(id)
  })

  ipcMain.handle('settings:update', async (_event, ui: Partial<Settings['ui']>): Promise<void> => {
    await store.updateUi(ui)
  })

  ipcMain.handle('shell:openExternal', async (_event, url: unknown): Promise<Result> => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return fail('仅支持 HTTP 或 HTTPS 链接')
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fail('仅支持 HTTP 或 HTTPS 链接')
    } catch {
      return fail('链接地址无效')
    }
    try {
      await shell.openExternal(url)
      return { ok: true }
    } catch (error) {
      return fail(`打开链接失败：${error instanceof Error ? error.message : String(error)}`)
    }
  })

  ipcMain.handle('openwith:list', () => listOpenWithApps())

  ipcMain.handle('openwith:open', (_event, appId: unknown, directory: unknown): Promise<Result> => {
    if (typeof appId !== 'string' || typeof directory !== 'string') {
      return Promise.resolve(fail('参数无效'))
    }
    return openWithApp(appId, directory)
  })

  ipcMain.handle('dialog:selectDirectory', async (): Promise<string | null> => {
    const win = getWindow()
    const result = win
      ? await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })
      : await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    if (result.canceled || !result.filePaths.length) return null
    return result.filePaths[0]
  })
}
