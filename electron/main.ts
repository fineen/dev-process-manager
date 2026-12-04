import { app, BrowserWindow } from 'electron'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { LogPayload, StatePayload } from '../shared/types'
import { ConfigStore } from './config-store'
import { registerIpc } from './ipc'
import { ProcessManager } from './process-manager'
import { createTray, type TrayHandle } from './tray'

const execFileAsync = promisify(execFile)

let mainWindow: BrowserWindow | null = null
let trayHandle: TrayHandle | null = null
let isQuitting = false
let persistTimer: NodeJS.Timeout | null = null

const store = new ConfigStore(join(app.getPath('userData'), 'config.json'))
const manager = new ProcessManager()

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    show: false,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#f7f8fa',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js')
    }
  })

  win.once('ready-to-show', () => win.show())

  win.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault()
      win.hide()
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function schedulePersistRuntime(): void {
  if (persistTimer) return
  persistTimer = setTimeout(() => {
    persistTimer = null
    const configs = store.get().processes
    const pgids = manager.getPgids().map((entry) => ({
      ...entry,
      command: configs.find((c) => c.id === entry.id)?.command ?? ''
    }))
    void store.setRuntime(manager.runningIds(), pgids)
  }, 300)
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function commandOf(pid: number): Promise<string> {
  try {
    const { stdout } = await execFileAsync('ps', ['-p', String(pid), '-o', 'command='], { timeout: 2000 })
    return stdout.trim()
  } catch {
    return ''
  }
}

async function cleanupStaleProcesses(): Promise<void> {
  const { lastPgids } = store.get()
  for (const record of lastPgids) {
    if (!record.command || !isAlive(record.pgid)) continue
    const command = await commandOf(record.pgid)
    if (!command || !command.includes(record.command.slice(0, 80))) continue
    try {
      process.kill(-record.pgid, 'SIGKILL')
    } catch {
      // 忽略清理失败
    }
  }
  await store.setRuntime(store.get().lastRunningIds, [])
}

async function restoreLastSession(): Promise<void> {
  const { lastRunningIds, processes } = store.get()
  for (const id of lastRunningIds) {
    const config = processes.find((p) => p.id === id)
    if (!config) continue
    manager.start(config)
  }
}

async function shutdown(): Promise<void> {
  if (isQuitting) return
  isQuitting = true
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = null
  }
  const configs = store.get().processes
  const pgids = manager.getPgids().map((entry) => ({
    ...entry,
    command: configs.find((c) => c.id === entry.id)?.command ?? ''
  }))
  await store.setRuntime(manager.runningIds(), pgids)
  await manager.stopAll()
  app.exit(0)
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())

  app.whenReady().then(async () => {
    await store.load()
    registerIpc({ manager, store, getWindow: () => mainWindow })

    manager.on('state', (payload: StatePayload) => {
      mainWindow?.webContents.send('process:state', payload)
      trayHandle?.refresh()
      schedulePersistRuntime()
    })
    manager.on('logs', (payload: LogPayload) => {
      mainWindow?.webContents.send('process:logs', payload)
    })

    mainWindow = createWindow()
    trayHandle = createTray({
      showWindow,
      startAll: () => void manager.startAll(store.get().processes),
      stopAll: () => void manager.stopAll(),
      quit: () => void shutdown(),
      getRunningCount: () => manager.runningIds().length
    })

    await cleanupStaleProcesses()
    await restoreLastSession()
  })

  app.on('activate', () => showWindow())

  app.on('before-quit', (event) => {
    if (isQuitting) return
    event.preventDefault()
    void shutdown()
  })
}
