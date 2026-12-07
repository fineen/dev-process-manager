import { promises as fs } from 'node:fs'
import { dirname } from 'node:path'
import { validateEnvironment } from '../shared/environment'
import type { PgidRecord, ProcessConfig, ProcessInput, Settings } from '../shared/types'

const MAX_PROCESSES = 200

function defaultSettings(): Settings {
  return {
    version: 1,
    processes: [],
    lastRunningIds: [],
    lastPgids: [],
    ui: { autoScroll: true }
  }
}

function normalize(raw: unknown): Settings {
  const base = defaultSettings()
  if (!raw || typeof raw !== 'object') return base
  const obj = raw as Partial<Settings>

  const processes: ProcessConfig[] = Array.isArray(obj.processes)
    ? obj.processes
        .filter(
          (p): p is ProcessConfig =>
            !!p &&
            typeof p.id === 'string' &&
            typeof p.name === 'string' &&
            typeof p.cwd === 'string' &&
            typeof p.command === 'string'
        )
        .slice(0, MAX_PROCESSES)
        .map((p, index) => ({
          id: p.id,
          name: p.name,
          cwd: p.cwd,
          command: p.command,
          env: validateEnvironment(p.env) === null ? { ...p.env } : {},
          createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
          order: typeof p.order === 'number' ? p.order : index
        }))
    : []

  const lastPgids: PgidRecord[] = Array.isArray(obj.lastPgids)
    ? obj.lastPgids.filter(
        (p): p is PgidRecord =>
          !!p && typeof p.id === 'string' && typeof p.pgid === 'number' && typeof p.command === 'string'
      )
    : []

  return {
    version: 1,
    processes,
    lastRunningIds: Array.isArray(obj.lastRunningIds)
      ? obj.lastRunningIds.filter((v): v is string => typeof v === 'string')
      : [],
    lastPgids,
    ui: {
      autoScroll: obj.ui?.autoScroll !== false,
      selectedId: typeof obj.ui?.selectedId === 'string' ? obj.ui.selectedId : undefined
    }
  }
}

export class ConfigStore {
  private data: Settings = defaultSettings()
  private queue: Promise<unknown> = Promise.resolve()
  private warning?: string

  constructor(private readonly filePath: string) {}

  async load(): Promise<void> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8')
      this.data = normalize(JSON.parse(raw))
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ENOENT') return
      try {
        await fs.rename(this.filePath, `${this.filePath}.bak`)
      } catch {
        // 备份失败时忽略，继续使用默认配置
      }
      this.data = defaultSettings()
      this.warning = '配置文件损坏，已备份为 config.json.bak 并重置为默认配置。'
    }
  }

  get(): Settings {
    return this.data
  }

  getWarning(): string | undefined {
    return this.warning
  }

  findProcess(id: string): ProcessConfig | undefined {
    return this.data.processes.find((p) => p.id === id)
  }

  async addProcess(input: ProcessInput): Promise<ProcessConfig> {
    return this.enqueue(async () => {
      const order = this.data.processes.reduce((max, p) => Math.max(max, p.order), -1) + 1
      const config: ProcessConfig = {
        id: crypto.randomUUID(),
        name: input.name.trim(),
        cwd: input.cwd.trim(),
        command: input.command.trim(),
        env: { ...input.env },
        createdAt: Date.now(),
        order
      }
      this.data.processes.push(config)
      await this.persist()
      return config
    })
  }

  async updateProcess(id: string, input: ProcessInput): Promise<boolean> {
    return this.enqueue(async () => {
      const target = this.findProcess(id)
      if (!target) return false
      target.name = input.name.trim()
      target.cwd = input.cwd.trim()
      target.command = input.command.trim()
      target.env = { ...input.env }
      await this.persist()
      return true
    })
  }

  async removeProcess(id: string): Promise<boolean> {
    return this.enqueue(async () => {
      const before = this.data.processes.length
      this.data.processes = this.data.processes.filter((p) => p.id !== id)
      this.data.lastRunningIds = this.data.lastRunningIds.filter((v) => v !== id)
      this.data.lastPgids = this.data.lastPgids.filter((v) => v.id !== id)
      if (this.data.ui.selectedId === id) this.data.ui.selectedId = undefined
      if (this.data.processes.length === before) return false
      await this.persist()
      return true
    })
  }

  async setRuntime(lastRunningIds: string[], lastPgids: PgidRecord[]): Promise<void> {
    return this.enqueue(async () => {
      this.data.lastRunningIds = lastRunningIds
      this.data.lastPgids = lastPgids
      await this.persist()
    })
  }

  async updateUi(ui: Partial<Settings['ui']>): Promise<void> {
    return this.enqueue(async () => {
      this.data.ui = { ...this.data.ui, ...ui }
      await this.persist()
    })
  }

  async reorderProcesses(ids: string[]): Promise<boolean> {
    return this.enqueue(async () => {
      if (!this.isCompleteOrder(ids)) return false
      const byId = new Map(this.data.processes.map((p) => [p.id, p]))
      const previous = this.data.processes
      const previousOrders = previous.map((p) => p.order)
      const next = ids.map((id) => byId.get(id) as ProcessConfig)
      next.forEach((config, index) => {
        config.order = index
      })
      this.data.processes = next
      try {
        await this.writeAtomically()
        return true
      } catch (error) {
        previous.forEach((config, index) => {
          config.order = previousOrders[index]
        })
        this.data.processes = previous
        throw error
      }
    })
  }

  private isCompleteOrder(ids: string[]): boolean {
    if (!Array.isArray(ids)) return false
    if (!ids.every((id) => typeof id === 'string')) return false
    if (ids.length !== this.data.processes.length) return false
    if (new Set(ids).size !== ids.length) return false
    const current = new Set(this.data.processes.map((p) => p.id))
    return ids.every((id) => current.has(id))
  }

  private enqueue<T>(task: () => Promise<T> | T): Promise<T> {
    const result = this.queue.then(task)
    // 单个任务失败不能中断后续队列
    this.queue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  private async persist(): Promise<void> {
    try {
      await this.writeAtomically()
    } catch {
      // 写入失败不阻塞后续操作，下一次写入会重试
    }
  }

  private async writeAtomically(): Promise<void> {
    const json = JSON.stringify(this.data, null, 2)
    await fs.mkdir(dirname(this.filePath), { recursive: true })
    const tmp = `${this.filePath}.tmp`
    await fs.writeFile(tmp, json, 'utf8')
    await fs.rename(tmp, this.filePath)
  }
}
