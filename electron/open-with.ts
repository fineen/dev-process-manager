import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { OpenWithApp, OpenWithKind, Result } from '../shared/types'

const execFileAsync = promisify(execFile)
const home = homedir()

export type OpenWithDefinition = {
  id: string
  label: string
  kind: OpenWithKind
  /** 应用包路径候选，按顺序探测 */
  appPaths: string[]
  /** 命令行工具名，应用包不存在时作为兜底 */
  commands: string[]
}

export type ResolvedOpenWithApp = Omit<OpenWithDefinition, 'appPaths' | 'commands'> & {
  appPath?: string
  command?: string
}

function appPath(...segments: string[]): string[] {
  return segments.map((segment) => (segment.startsWith('/') ? segment : join(home, segment)))
}

export const OPEN_WITH_DEFINITIONS: OpenWithDefinition[] = [
  {
    id: 'finder',
    label: 'Finder',
    kind: 'finder',
    appPaths: ['/System/Library/CoreServices/Finder.app'],
    commands: []
  },
  {
    id: 'terminal',
    label: 'Terminal',
    kind: 'terminal',
    appPaths: ['/System/Applications/Utilities/Terminal.app', '/Applications/Utilities/Terminal.app'],
    commands: []
  },
  {
    id: 'iterm2',
    label: 'iTerm2',
    kind: 'terminal',
    appPaths: appPath('Applications/iTerm.app', '/Applications/iTerm.app'),
    commands: []
  },
  {
    id: 'vscode',
    label: 'VS Code',
    kind: 'editor',
    appPaths: appPath('Applications/Visual Studio Code.app', '/Applications/Visual Studio Code.app'),
    commands: ['code']
  },
  {
    id: 'cursor',
    label: 'Cursor',
    kind: 'editor',
    appPaths: appPath('Applications/Cursor.app', '/Applications/Cursor.app'),
    commands: ['cursor']
  },
  {
    id: 'trae',
    label: 'TraeCode',
    kind: 'editor',
    appPaths: appPath('Applications/Trae.app', '/Applications/Trae.app'),
    commands: ['trae']
  },
  {
    id: 'trae-cn',
    label: 'TraeCode CN',
    kind: 'editor',
    appPaths: appPath('Applications/Trae CN.app', '/Applications/Trae CN.app'),
    commands: ['trae-cn']
  },
  {
    id: 'webstorm',
    label: 'WebStorm',
    kind: 'editor',
    appPaths: appPath('Applications/WebStorm.app', '/Applications/WebStorm.app'),
    commands: ['webstorm']
  }
]

export function resolveInstalledApps(
  definitions: readonly OpenWithDefinition[],
  isAppInstalled: (path: string) => boolean,
  isCommandAvailable: (command: string) => boolean
): ResolvedOpenWithApp[] {
  const resolved: ResolvedOpenWithApp[] = []
  for (const definition of definitions) {
    const foundPath = definition.appPaths.find(isAppInstalled)
    const foundCommand = definition.commands.find(isCommandAvailable)
    if (!foundPath && !foundCommand) continue
    resolved.push({
      id: definition.id,
      label: definition.label,
      kind: definition.kind,
      appPath: foundPath,
      command: foundCommand
    })
  }
  return resolved
}

function isAppInstalled(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function shellPath(): string {
  return process.env.SHELL || '/bin/zsh'
}

async function isCommandAvailable(command: string): Promise<boolean> {
  try {
    // 通过登录 shell 探测，保证能看到用户配置的 PATH
    await execFileAsync(shellPath(), ['-lc', `command -v ${command}`], { timeout: 3000 })
    return true
  } catch {
    return false
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function findIcnsFile(appPath: string): Promise<string | undefined> {
  const resources = join(appPath, 'Contents', 'Resources')
  try {
    // 优先使用 Info.plist 声明的图标文件
    const { stdout } = await execFileAsync(
      'plutil',
      ['-extract', 'CFBundleIconFile', 'raw', '-o', '-', join(appPath, 'Contents', 'Info.plist')],
      { timeout: 3000 }
    )
    const name = stdout.trim()
    if (name) {
      const file = name.endsWith('.icns') ? name : `${name}.icns`
      const candidate = join(resources, file)
      if (await pathExists(candidate)) return candidate
    }
  } catch {
    // 未声明时退回扫描 Resources 目录
  }
  try {
    const entries = await readdir(resources)
    const candidate = entries.find((entry) => entry.toLowerCase().endsWith('.icns'))
    return candidate ? join(resources, candidate) : undefined
  } catch {
    return undefined
  }
}

async function readIcon(appPath: string): Promise<string | undefined> {
  // app.getFileIcon 在部分 macOS 版本上只返回通用空白图标，改为解析 .icns 并转成 PNG
  const icnsPath = await findIcnsFile(appPath)
  if (!icnsPath) return undefined
  const tempDir = await mkdtemp(join(tmpdir(), 'process-manager-icon-'))
  const pngPath = join(tempDir, 'icon.png')
  try {
    await execFileAsync('sips', ['-s', 'format', 'png', '-z', '32', '32', icnsPath, '--out', pngPath], {
      timeout: 5000
    })
    return `data:image/png;base64,${(await readFile(pngPath)).toString('base64')}`
  } catch {
    return undefined
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}

let cachedResolved: ResolvedOpenWithApp[] | null = null
let cachedApps: OpenWithApp[] | null = null

async function resolveAll(): Promise<ResolvedOpenWithApp[]> {
  if (cachedResolved) return cachedResolved
  const commands = [...new Set(OPEN_WITH_DEFINITIONS.flatMap((definition) => definition.commands))]
  const availability = new Map<string, boolean>()
  await Promise.all(
    commands.map(async (command) => {
      availability.set(command, await isCommandAvailable(command))
    })
  )
  cachedResolved = resolveInstalledApps(
    OPEN_WITH_DEFINITIONS,
    isAppInstalled,
    (command) => availability.get(command) === true
  )
  return cachedResolved
}

export async function listOpenWithApps(): Promise<OpenWithApp[]> {
  if (cachedApps) return cachedApps
  const resolved = await resolveAll()
  cachedApps = await Promise.all(
    resolved.map(async ({ id, label, kind, appPath: bundlePath }) => ({
      id,
      label,
      kind,
      icon: bundlePath ? await readIcon(bundlePath) : undefined
    }))
  )
  return cachedApps
}

export async function openWithApp(appId: string, directory: string): Promise<Result> {
  let exists = false
  try {
    exists = statSync(directory).isDirectory()
  } catch {
    exists = false
  }
  if (!exists) return { ok: false, error: '工作目录不存在' }

  const resolved = await resolveAll()
  const target = resolved.find((item) => item.id === appId)
  if (!target) return { ok: false, error: '未找到该应用' }

  try {
    if (target.kind === 'finder') {
      await execFileAsync('open', [directory], { timeout: 5000 })
    } else if (target.appPath) {
      await execFileAsync('open', ['-a', target.appPath, directory], { timeout: 5000 })
    } else if (target.command) {
      // 仅装有命令行工具时，用登录 shell 执行，保证能解析到工具路径
      await execFileAsync(shellPath(), ['-lc', 'exec "$0" "$1"', target.command, directory], { timeout: 5000 })
    } else {
      return { ok: false, error: '未找到该应用' }
    }
    return { ok: true }
  } catch (error) {
    return { ok: false, error: `打开失败：${error instanceof Error ? error.message : String(error)}` }
  }
}
