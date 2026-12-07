import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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
})
