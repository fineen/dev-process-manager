import { describe, expect, it } from 'vitest'

import { OPEN_WITH_DEFINITIONS, resolveInstalledApps, type OpenWithDefinition } from '../electron/open-with'

const definition = (
  id: string,
  appPaths: string[],
  commands: string[] = []
): OpenWithDefinition => ({ id, label: id, kind: 'editor', appPaths, commands })

describe('resolveInstalledApps', () => {
  it('只保留已安装的应用，并按定义顺序返回', () => {
    const installed = new Set(['/Applications/A.app', '/Applications/C.app'])
    const result = resolveInstalledApps(
      [definition('a', ['/Applications/A.app']), definition('b', ['/Applications/B.app']), definition('c', ['/Applications/C.app'])],
      (path) => installed.has(path),
      () => false
    )
    expect(result.map((item) => item.id)).toEqual(['a', 'c'])
    expect(result[0].appPath).toBe('/Applications/A.app')
  })

  it('应用包不存在但命令行可用时保留命令兜底', () => {
    const result = resolveInstalledApps(
      [definition('vscode', ['/Applications/Visual Studio Code.app'], ['code'])],
      () => false,
      (command) => command === 'code'
    )
    expect(result).toHaveLength(1)
    expect(result[0].appPath).toBeUndefined()
    expect(result[0].command).toBe('code')
  })

  it('应用包与命令都不存在时过滤掉', () => {
    const result = resolveInstalledApps(
      [definition('webstorm', ['/Applications/WebStorm.app'], ['webstorm'])],
      () => false,
      () => false
    )
    expect(result).toEqual([])
  })

  it('内置定义包含 Finder 与 Terminal', () => {
    const ids = OPEN_WITH_DEFINITIONS.map((item) => item.id)
    expect(ids).toContain('finder')
    expect(ids).toContain('terminal')
  })
})
