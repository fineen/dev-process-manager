import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfigStore } from '../electron/config-store'
import { registerIpc } from '../electron/ipc'
import type { ProcessManager } from '../electron/process-manager'
import type { ProcessConfig } from '../shared/types'

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler)
  },
  shell: { openExternal: vi.fn() },
  dialog: {}
}))

function createManager() {
  return {
    start: vi.fn(),
    stop: vi.fn(),
    restart: vi.fn(),
    startAll: vi.fn(async () => ({ ok: true as const })),
    stopAll: vi.fn(async () => ({ ok: true as const })),
    restartAll: vi.fn(async () => ({ ok: true as const })),
    getStates: vi.fn(() => ({})),
    getLogs: vi.fn(() => []),
    clearLogs: vi.fn()
  }
}

function handler(channel: string): (...args: unknown[]) => unknown {
  const fn = handlers.get(channel)
  expect(fn, `应注册 ${channel} 通道`).toBeDefined()
  return fn as (...args: unknown[]) => unknown
}

let dir = ''
let store: ConfigStore
let manager: ReturnType<typeof createManager>

async function create(name: string): Promise<ProcessConfig> {
  return store.addProcess({ name, cwd: dir, command: 'run' })
}

async function reorder(ids: unknown): Promise<unknown> {
  return handler('processes:reorder')(undefined, ids)
}

beforeEach(async () => {
  handlers.clear()
  dir = await mkdtemp(join(tmpdir(), 'dpm-reorder-ipc-'))
  store = new ConfigStore(join(dir, 'config.json'))
  await store.load()
  manager = createManager()
  registerIpc({
    manager: manager as unknown as ProcessManager,
    store,
    getWindow: () => null
  })
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('进程排序 IPC', () => {
  it('完整 ID 列表保存成功且不触发进程启停', async () => {
    const a = await create('A')
    const b = await create('B')
    const c = await create('C')

    expect(await reorder([c.id, a.id, b.id])).toEqual({ ok: true })
    expect(store.get().processes.map((p) => p.id)).toEqual([c.id, a.id, b.id])
    expect(manager.start).not.toHaveBeenCalled()
    expect(manager.stop).not.toHaveBeenCalled()
    expect(manager.restart).not.toHaveBeenCalled()
    expect(manager.startAll).not.toHaveBeenCalled()
    expect(manager.restartAll).not.toHaveBeenCalled()
  })

  it.each([
    ['null', null],
    ['字符串', 'a'],
    ['对象', { ids: [] }],
    ['含非字符串', ['a', 1]],
    ['重复 ID', ['x', 'x']]
  ])('拒绝无效参数：%s', async (_label, ids) => {
    await create('A')
    await create('B')
    const spy = vi.spyOn(store, 'reorderProcesses')
    expect(await reorder(ids)).toMatchObject({ ok: false })
    expect(spy).not.toHaveBeenCalled()
    expect(store.get().processes.map((p) => p.name)).toEqual(['A', 'B'])
  })

  it('ID 集合变化时返回列表已变化提示', async () => {
    const a = await create('A')
    const b = await create('B')
    await create('C')

    expect(await reorder([a.id, b.id])).toEqual({ ok: false, error: '进程列表已变化，请重试' })
    expect(store.get().processes.map((p) => p.name)).toEqual(['A', 'B', 'C'])
  })

  it('存储写入异常时返回保存失败提示', async () => {
    const a = await create('A')
    const b = await create('B')
    vi.spyOn(store, 'reorderProcesses').mockRejectedValueOnce(new Error('磁盘写入失败'))

    expect(await reorder([b.id, a.id])).toEqual({ ok: false, error: '保存排序失败，请重试' })
  })

  it('排序后批量启动与重启使用新顺序', async () => {
    const a = await create('A')
    const b = await create('B')
    const c = await create('C')

    expect(await reorder([c.id, b.id, a.id])).toEqual({ ok: true })
    await handler('processes:startAll')(undefined)
    await handler('processes:restartAll')(undefined)

    const idsOf = (call: unknown[] | undefined): string[] =>
      ((call?.[0] as ProcessConfig[] | undefined) ?? []).map((config) => config.id)
    expect(manager.startAll).toHaveBeenCalledTimes(1)
    expect(manager.restartAll).toHaveBeenCalledTimes(1)
    expect(idsOf(manager.startAll.mock.calls[0])).toEqual([c.id, b.id, a.id])
    expect(idsOf(manager.restartAll.mock.calls[0])).toEqual([c.id, b.id, a.id])
  })

  it('新增或删除进程后旧列表提交被拒绝', async () => {
    const a = await create('A')
    const b = await create('B')
    const c = await create('C')
    const d = await create('D')

    expect(await reorder([a.id, b.id, c.id])).toEqual({ ok: false, error: '进程列表已变化，请重试' })
    expect(await reorder([a.id, b.id, c.id, d.id])).toEqual({ ok: true })

    await store.removeProcess(b.id)
    expect(await reorder([a.id, b.id, c.id, d.id])).toEqual({ ok: false, error: '进程列表已变化，请重试' })
    expect(store.get().processes.map((p) => p.id)).toEqual([a.id, c.id, d.id])
  })
})
