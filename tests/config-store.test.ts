import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfigStore } from '../electron/config-store'

let dir = ''
let file = ''

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'dpm-config-'))
  file = join(dir, 'config.json')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('ConfigStore', () => {
  it('多个环境变量在添加、修改、清空后均可持久化，保留值中的空格', async () => {
    const store = new ConfigStore(file)
    const input = { name: '后端', cwd: dir, command: 'npm start' }
    const env = { NODE_ENV: 'development', TOKEN: ' a=b $HOME ', EMPTY: '' }
    const created = await store.addProcess({ ...input, env })
    const reloaded = new ConfigStore(file)
    await reloaded.load()
    expect(reloaded.findProcess(created.id)?.env).toEqual(env)

    await reloaded.updateProcess(created.id, { ...input, env: { PORT: '8080' } })
    await store.load()
    expect(store.findProcess(created.id)?.env).toEqual({ PORT: '8080' })
    await store.updateProcess(created.id, { ...input, env: {} })
    await reloaded.load()
    expect(reloaded.findProcess(created.id)?.env).toEqual({})
  })

  it('保存并重新加载进程配置', async () => {
    const store = new ConfigStore(file)
    await store.load()
    const created = await store.addProcess({ name: '后端', cwd: dir, command: 'npm run dev' })
    await store.updateUi({ autoScroll: false, selectedId: created.id })
    await store.setRuntime([created.id], [{ id: created.id, pgid: 1234, command: 'npm run dev' }])

    const reloaded = new ConfigStore(file)
    await reloaded.load()
    const data = reloaded.get()
    expect(data.processes).toHaveLength(1)
    expect(data.processes[0].name).toBe('后端')
    expect(data.processes[0].env).toEqual({})
    expect(data.ui.autoScroll).toBe(false)
    expect(data.lastRunningIds).toEqual([created.id])
    expect(data.lastPgids[0].pgid).toBe(1234)
  })

  it('更新与删除进程', async () => {
    const store = new ConfigStore(file)
    await store.load()
    const created = await store.addProcess({ name: '前端', cwd: dir, command: 'npm run dev' })
    expect(await store.updateProcess(created.id, { name: '前端2', cwd: dir, command: 'npm start' })).toBe(true)
    expect(store.findProcess(created.id)?.name).toBe('前端2')
    expect(await store.removeProcess(created.id)).toBe(true)
    expect(store.get().processes).toHaveLength(0)
  })

  it('配置损坏时备份并回退默认值', async () => {
    await writeFile(file, '{ not valid json', 'utf8')
    const store = new ConfigStore(file)
    await store.load()
    expect(store.getWarning()).toContain('配置文件损坏')
    expect(store.get().processes).toHaveLength(0)
    expect(existsSync(`${file}.bak`)).toBe(true)
    expect(await readFile(`${file}.bak`, 'utf8')).toContain('not valid json')
  })

  it('排序后内存与重新加载均保留新顺序，order 连续且其它数据保留', async () => {
    const store = new ConfigStore(file)
    await store.load()
    const input = { cwd: dir, command: 'run' }
    const a = await store.addProcess({ ...input, name: 'A', env: { TOKEN: ' a=b ' } })
    const b = await store.addProcess({ ...input, name: 'B' })
    const c = await store.addProcess({ ...input, name: 'C' })
    await store.updateUi({ autoScroll: false, selectedId: b.id })
    await store.setRuntime([a.id], [{ id: a.id, pgid: 4242, command: 'run' }])

    expect(await store.reorderProcesses([c.id, a.id, b.id])).toBe(true)
    expect(store.get().processes.map((p) => p.id)).toEqual([c.id, a.id, b.id])
    expect(store.get().processes.map((p) => p.order)).toEqual([0, 1, 2])
    expect(store.get().ui).toEqual({ autoScroll: false, selectedId: b.id })
    expect(store.get().lastRunningIds).toEqual([a.id])
    expect(store.get().lastPgids).toEqual([{ id: a.id, pgid: 4242, command: 'run' }])
    expect(store.findProcess(a.id)?.env).toEqual({ TOKEN: ' a=b ' })

    const reloaded = new ConfigStore(file)
    await reloaded.load()
    expect(reloaded.get().processes.map((p) => p.id)).toEqual([c.id, a.id, b.id])
    expect(reloaded.get().processes.map((p) => p.order)).toEqual([0, 1, 2])

    const d = await reloaded.addProcess({ ...input, name: 'D' })
    expect(reloaded.get().processes.map((p) => p.id)).toEqual([c.id, a.id, b.id, d.id])
    expect(reloaded.get().processes.map((p) => p.order)).toEqual([0, 1, 2, 3])

    const again = new ConfigStore(file)
    await again.load()
    expect(again.get().processes.map((p) => p.id)).toEqual([c.id, a.id, b.id, d.id])
  })

  it('拒绝重复、遗漏、未知 ID 与非字符串内容，且不改变内存和文件', async () => {
    const store = new ConfigStore(file)
    await store.load()
    const input = { cwd: dir, command: 'run' }
    const a = await store.addProcess({ ...input, name: 'A' })
    const b = await store.addProcess({ ...input, name: 'B' })
    const c = await store.addProcess({ ...input, name: 'C' })
    const before = await readFile(file, 'utf8')

    expect(await store.reorderProcesses([a.id, a.id, c.id])).toBe(false)
    expect(await store.reorderProcesses([a.id, c.id])).toBe(false)
    expect(await store.reorderProcesses([])).toBe(false)
    expect(await store.reorderProcesses([c.id, b.id, a.id, 'unknown'])).toBe(false)
    expect(await store.reorderProcesses([a.id, b.id, 1 as unknown as string])).toBe(false)

    expect(store.get().processes.map((p) => p.id)).toEqual([a.id, b.id, c.id])
    expect(store.get().processes.map((p) => p.order)).toEqual([0, 1, 2])
    expect(await readFile(file, 'utf8')).toBe(before)
  })

  it('空列表与单项排序成功', async () => {
    const store = new ConfigStore(file)
    await store.load()
    expect(await store.reorderProcesses([])).toBe(true)
    const a = await store.addProcess({ name: 'A', cwd: dir, command: 'run' })
    expect(await store.reorderProcesses([a.id])).toBe(true)
    expect(store.get().processes.map((p) => p.id)).toEqual([a.id])
    expect(store.get().processes.map((p) => p.order)).toEqual([0])
  })

  it('写入失败时排序 Promise 拒绝并恢复原顺序，随后可再次排序', async () => {
    const store = new ConfigStore(file)
    await store.load()
    const input = { cwd: dir, command: 'run' }
    const a = await store.addProcess({ ...input, name: 'A' })
    const b = await store.addProcess({ ...input, name: 'B' })
    const c = await store.addProcess({ ...input, name: 'C' })

    const fsPromises = (await import('node:fs')).promises
    const rename = vi.spyOn(fsPromises, 'rename').mockRejectedValueOnce(new Error('磁盘写入失败'))
    try {
      await expect(store.reorderProcesses([c.id, a.id, b.id])).rejects.toThrow('磁盘写入失败')
    } finally {
      rename.mockRestore()
    }
    expect(store.get().processes.map((p) => p.id)).toEqual([a.id, b.id, c.id])
    expect(store.get().processes.map((p) => p.order)).toEqual([0, 1, 2])

    const reloaded = new ConfigStore(file)
    await reloaded.load()
    expect(reloaded.get().processes.map((p) => p.id)).toEqual([a.id, b.id, c.id])

    expect(await store.reorderProcesses([c.id, a.id, b.id])).toBe(true)
    expect(store.get().processes.map((p) => p.id)).toEqual([c.id, a.id, b.id])
  })

  it('排序写入失败期间提交的其他修改不会丢失，失败排序不会覆盖后续更新', async () => {
    const store = new ConfigStore(file)
    await store.load()
    const input = { cwd: dir, command: 'run' }
    const a = await store.addProcess({ ...input, name: 'A' })
    const b = await store.addProcess({ ...input, name: 'B' })
    const c = await store.addProcess({ ...input, name: 'C' })

    const fsPromises = (await import('node:fs')).promises
    let release: () => void = () => {}
    const blocked = new Promise<void>((_resolve, reject) => {
      release = () => reject(new Error('磁盘写入失败'))
    })
    const rename = vi.spyOn(fsPromises, 'rename').mockImplementationOnce(() => blocked)

    let reorderError: unknown
    const reorder = store.reorderProcesses([c.id, b.id, a.id]).catch((error: unknown) => {
      reorderError = error
    })
    await waitFor(() => rename.mock.calls.length > 0)

    const edited = store.updateProcess(a.id, { name: 'A2', cwd: dir, command: 'run2' })
    const added = store.addProcess({ ...input, name: 'D' })
    const ui = store.updateUi({ autoScroll: false })
    const runtime = store.setRuntime([b.id], [{ id: b.id, pgid: 7, command: 'run' }])

    release()
    await reorder
    const [, d] = await Promise.all([edited, added, ui, runtime])
    rename.mockRestore()

    expect(reorderError).toBeInstanceOf(Error)
    expect(store.get().processes.map((p) => p.id)).toEqual([a.id, b.id, c.id, d.id])
    expect(store.findProcess(a.id)?.name).toBe('A2')
    expect(store.get().ui.autoScroll).toBe(false)
    expect(store.get().lastRunningIds).toEqual([b.id])
    expect(store.get().lastPgids).toEqual([{ id: b.id, pgid: 7, command: 'run' }])

    const reloaded = new ConfigStore(file)
    await reloaded.load()
    expect(reloaded.get().processes.map((p) => p.id)).toEqual(store.get().processes.map((p) => p.id))
    expect(reloaded.findProcess(a.id)?.name).toBe('A2')
    expect(reloaded.get().ui.autoScroll).toBe(false)
  })
})

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('等待条件超时')
}
