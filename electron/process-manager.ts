import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { StringDecoder } from 'node:string_decoder'
import type { ProcessConfig, RuntimeState } from '../shared/types'

const MAX_LINES = 5000
const FLUSH_MS = 100
const STOP_TIMEOUT_MS = 5000
const PORT_SCAN_MS = 2000
const USAGE_MS = 10000
const LSOF_PATH = '/usr/sbin/lsof'
const PS_PATH = '/bin/ps'

export type Shell = {
  path: string
  args: (command: string) => string[]
}

export const defaultShell: Shell = {
  path: '/bin/zsh',
  args: (command) => ['-lic', command]
}

type Managed = {
  child: ChildProcess | null
  state: RuntimeState
  lines: string[]
  current: string
  pending: string[]
  stopRequested: boolean
  flushTimer: NodeJS.Timeout | null
  outDecoder: StringDecoder
  errDecoder: StringDecoder
}

export type StartResult = { ok: true } | { ok: false; error: string }

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** 解析 lsof -F n 输出中的监听端口，如 "n*:3000"、"n127.0.0.1:5173"、"n[::1]:8080" */
export function parsePorts(output: string): number[] {
  const ports = new Set<number>()
  for (const line of output.split('\n')) {
    if (!line.startsWith('n')) continue
    const address = line.slice(1)
    const index = address.lastIndexOf(':')
    if (index === -1) continue
    const port = Number(address.slice(index + 1))
    if (Number.isInteger(port) && port > 0 && port <= 65535) ports.add(port)
  }
  return [...ports].sort((a, b) => a - b)
}

/** 解析 ps -axo pgid=,pcpu=,rss= 输出，按 pgid 聚合 CPU（百分比）与 RSS（KB 转字节） */
export function parseUsage(output: string): Map<number, { cpu: number; rssBytes: number }> {
  const usage = new Map<number, { cpu: number; rssBytes: number }>()
  for (const raw of output.split('\n')) {
    const cols = raw.trim().split(/\s+/)
    if (cols.length < 3) continue
    const pgid = Number.parseInt(cols[0], 10)
    if (!Number.isInteger(pgid) || pgid <= 0) continue
    const cpu = Number.parseFloat(cols[1]) || 0
    const rssKB = Number.parseInt(cols[2], 10) || 0
    const entry = usage.get(pgid) ?? { cpu: 0, rssBytes: 0 }
    entry.cpu += cpu
    entry.rssBytes += rssKB * 1024
    usage.set(pgid, entry)
  }
  return usage
}

export class ProcessManager extends EventEmitter {
  private items = new Map<string, Managed>()
  private portTimer: NodeJS.Timeout | null = null
  private scanningPorts = false
  private usageTimer: NodeJS.Timeout | null = null
  private samplingUsage = false

  constructor(
    private readonly shell: Shell = defaultShell,
    private readonly usageMs: number = USAGE_MS
  ) {
    super()
  }

  start(config: ProcessConfig): StartResult {
    const existing = this.items.get(config.id)
    if (existing?.child) return { ok: true }

    const managed = this.ensure(config.id)
    // 启动前清空上一轮日志，避免新旧输出混杂
    this.resetLogs(config.id, managed)

    const command = config.command.trim()
    if (!command) return this.fail(config.id, '启动命令为空')
    if (!existsSync(config.cwd)) return this.fail(config.id, `工作目录不存在：${config.cwd}`)

    managed.stopRequested = false
    managed.current = ''
    managed.outDecoder = new StringDecoder('utf8')
    managed.errDecoder = new StringDecoder('utf8')
    managed.state = { status: 'starting', startedAt: Date.now() }
    this.emitState(config.id)

    let child: ChildProcess
    try {
      const env = { ...process.env, ...config.env }
      child = spawn(this.shell.path, this.shell.args(command), {
        cwd: config.cwd,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          // 已指定禁用颜色时不再强制开启，避免子进程产生冲突警告。
          ...(env.NO_COLOR === undefined ? { FORCE_COLOR: '1' } : {}),
          TERM: 'xterm-256color',
          ...config.env
        }
      })
    } catch (err) {
      return this.fail(config.id, `启动失败：${(err as Error).message}`)
    }

    managed.child = child

    child.on('spawn', () => {
      if (managed.child !== child) return
      managed.state = { status: 'running', pid: child.pid, startedAt: managed.state.startedAt ?? Date.now() }
      this.emitState(config.id)
      this.ensurePortTimer()
      this.ensureUsageTimer()
    })

    child.stdout?.on('data', (chunk: Buffer) => this.consume(config.id, managed, 'out', chunk))
    child.stderr?.on('data', (chunk: Buffer) => this.consume(config.id, managed, 'err', chunk))

    child.on('error', (err) => {
      this.pushLine(config.id, managed, `[启动失败] ${err.message}`)
      managed.child = null
      managed.state = { status: 'crashed', error: err.message, startedAt: managed.state.startedAt }
      this.emitState(config.id)
      this.stopPortTimerIfIdle()
      this.stopUsageTimerIfIdle()
    })

    child.on('exit', (code, signal) => {
      const wasStopping = managed.stopRequested
      managed.child = null
      managed.stopRequested = false

      const rest = managed.outDecoder.end() + managed.errDecoder.end()
      if (rest) this.consumeText(config.id, managed, rest)
      if (managed.current) this.commitLine(config.id, managed)

      if (wasStopping) {
        managed.state = { status: 'stopped', exitCode: code ?? undefined, startedAt: managed.state.startedAt }
      } else if (code === 0) {
        managed.state = { status: 'stopped', exitCode: 0, startedAt: managed.state.startedAt }
      } else {
        const reason = signal ? `被信号 ${signal} 终止` : `退出码 ${code ?? '未知'}`
        managed.state = {
          status: 'crashed',
          exitCode: code ?? undefined,
          error: `进程异常退出（${reason}）`,
          startedAt: managed.state.startedAt
        }
        this.pushLine(config.id, managed, `[进程退出] ${reason}`)
      }
      this.emitState(config.id)
      this.stopPortTimerIfIdle()
      this.stopUsageTimerIfIdle()
    })

    return { ok: true }
  }

  async stop(id: string): Promise<StartResult> {
    const managed = this.items.get(id)
    const child = managed?.child
    const pid = managed?.state.pid
    if (!managed || !child || !pid) return { ok: true }

    managed.stopRequested = true
    managed.state = { ...managed.state, status: 'stopping' }
    this.emitState(id)

    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
    this.killGroup(pid, 'SIGTERM')
    await Promise.race([exited, delay(STOP_TIMEOUT_MS)])
    if (managed.child === child) {
      this.killGroup(pid, 'SIGKILL')
      await Promise.race([exited, delay(1000)])
    }
    return { ok: true }
  }

  async restart(config: ProcessConfig): Promise<StartResult> {
    await this.stop(config.id)
    return this.start(config)
  }

  async startAll(configs: ProcessConfig[]): Promise<StartResult> {
    const results = await Promise.all(configs.map((config) => Promise.resolve(this.start(config))))
    return results.find((r) => !r.ok) ?? { ok: true }
  }

  async stopAll(ids?: string[]): Promise<StartResult> {
    const targets = ids ?? this.runningIds()
    await Promise.all(targets.map((id) => this.stop(id)))
    return { ok: true }
  }

  async restartAll(configs: ProcessConfig[]): Promise<StartResult> {
    await this.stopAll(configs.map((c) => c.id))
    return this.startAll(configs)
  }

  getState(id: string): RuntimeState {
    return this.items.get(id)?.state ?? { status: 'stopped' }
  }

  getStates(): Record<string, RuntimeState> {
    const out: Record<string, RuntimeState> = {}
    for (const [id, managed] of this.items) out[id] = managed.state
    return out
  }

  getLogs(id: string): string[] {
    return this.items.get(id)?.lines.slice() ?? []
  }

  clearLogs(id: string): void {
    const managed = this.items.get(id)
    if (!managed) return
    this.resetLogs(id, managed)
  }

  runningIds(): string[] {
    return [...this.items.entries()]
      .filter(([, m]) => m.child && (m.state.status === 'running' || m.state.status === 'starting'))
      .map(([id]) => id)
  }

  getPgids(): { id: string; pgid: number }[] {
    return [...this.items.entries()]
      .filter(([, m]) => m.child && typeof m.state.pid === 'number')
      .map(([id, m]) => ({ id, pgid: m.state.pid as number }))
  }

  private ensurePortTimer(): void {
    if (this.portTimer) return
    this.portTimer = setInterval(() => void this.scanPorts(), PORT_SCAN_MS)
    this.portTimer.unref?.()
  }

  private stopPortTimerIfIdle(): void {
    if ([...this.items.values()].some((managed) => managed.child)) return
    if (!this.portTimer) return
    clearInterval(this.portTimer)
    this.portTimer = null
  }

  private ensureUsageTimer(): void {
    if (this.usageTimer) return
    this.usageTimer = setInterval(() => void this.scanUsage(), this.usageMs)
    this.usageTimer.unref?.()
  }

  private stopUsageTimerIfIdle(): void {
    if ([...this.items.values()].some((managed) => managed.child)) return
    if (!this.usageTimer) return
    clearInterval(this.usageTimer)
    this.usageTimer = null
  }

  /** 一次 ps 调用采集所有运行中进程组的 CPU 与 RSS，按 pgid（即组长 pid）聚合 */
  private async scanUsage(): Promise<void> {
    if (this.samplingUsage) return
    this.samplingUsage = true
    try {
      const targets = [...this.items.entries()]
        .filter(([, managed]) => managed.child && managed.state.status === 'running' && typeof managed.state.pid === 'number')
        .map(([id, managed]) => ({ id, managed, child: managed.child }))
      if (targets.length === 0) return
      const usage = await new Promise<Map<number, { cpu: number; rssBytes: number }>>((resolve) => {
        execFile(PS_PATH, ['-axo', 'pgid=,pcpu=,rss='], { timeout: 2000 }, (error, stdout) => {
          if (error && !stdout) return resolve(new Map())
          resolve(parseUsage(stdout))
        })
      })
      for (const { id, managed, child } of targets) {
        if (managed.child !== child) continue
        const entry = usage.get(managed.state.pid as number) ?? { cpu: 0, rssBytes: 0 }
        if (managed.state.cpu === entry.cpu && managed.state.mem === entry.rssBytes) continue
        managed.state = { ...managed.state, cpu: entry.cpu, mem: entry.rssBytes }
        this.emitState(id)
      }
    } finally {
      this.samplingUsage = false
    }
  }

  private async scanPorts(): Promise<void> {
    if (this.scanningPorts) return
    this.scanningPorts = true
    try {
      const targets = [...this.items.entries()]
        .filter(([, managed]) => managed.child && managed.state.status === 'running' && typeof managed.state.pid === 'number')
        .map(([id, managed]) => ({ id, managed, child: managed.child }))
      await Promise.all(
        targets.map(async ({ id, managed, child }) => {
          const ports = await this.listeningPorts(managed.state.pid as number)
          if (managed.child !== child) return
          const current = managed.state.ports ?? []
          if (current.length === ports.length && current.every((port, index) => port === ports[index])) return
          managed.state = { ...managed.state, ports }
          this.emitState(id)
        })
      )
    } finally {
      this.scanningPorts = false
    }
  }

  private listeningPorts(pgid: number): Promise<number[]> {
    return new Promise((resolve) => {
      execFile(
        LSOF_PATH,
        ['-nP', '-iTCP', '-sTCP:LISTEN', '-a', '-g', String(pgid), '-F', 'n'],
        { timeout: 2000 },
        (error, stdout) => {
          if (error && !stdout) return resolve([])
          resolve(parsePorts(stdout))
        }
      )
    })
  }

  async dispose(): Promise<void> {
    await this.stopAll()
    if (this.portTimer) {
      clearInterval(this.portTimer)
      this.portTimer = null
    }
    if (this.usageTimer) {
      clearInterval(this.usageTimer)
      this.usageTimer = null
    }
    for (const managed of this.items.values()) {
      if (managed.flushTimer) clearTimeout(managed.flushTimer)
      managed.flushTimer = null
    }
  }

  private ensure(id: string): Managed {
    const existing = this.items.get(id)
    if (existing) return existing
    const created: Managed = {
      child: null,
      state: { status: 'stopped' },
      lines: [],
      current: '',
      pending: [],
      stopRequested: false,
      flushTimer: null,
      outDecoder: new StringDecoder('utf8'),
      errDecoder: new StringDecoder('utf8')
    }
    this.items.set(id, created)
    return created
  }

  /** 清空日志缓冲并通知渲染进程重置，避免残留旧输出 */
  private resetLogs(id: string, managed: Managed): void {
    if (managed.flushTimer) {
      clearTimeout(managed.flushTimer)
      managed.flushTimer = null
    }
    managed.lines = []
    managed.pending = []
    managed.current = ''
    this.emit('logs', { id, lines: [], reset: true })
  }

  private fail(id: string, error: string): StartResult {
    const managed = this.ensure(id)
    managed.state = { status: 'crashed', error }
    this.pushLine(id, managed, `[启动失败] ${error}`)
    this.emitState(id)
    return { ok: false, error }
  }

  private emitState(id: string): void {
    this.emit('state', { id, state: { ...this.getState(id) } })
  }

  private consume(id: string, managed: Managed, which: 'out' | 'err', chunk: Buffer): void {
    const decoder = which === 'out' ? managed.outDecoder : managed.errDecoder
    this.consumeText(id, managed, decoder.write(chunk))
  }

  private consumeText(id: string, managed: Managed, text: string): void {
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]
      if (ch === '\r') {
        if (text[i + 1] === '\n') {
          i++
          this.commitLine(id, managed)
        } else {
          managed.current = ''
        }
      } else if (ch === '\n') {
        this.commitLine(id, managed)
      } else {
        managed.current += ch
      }
    }
  }

  private commitLine(id: string, managed: Managed): void {
    const line = managed.current.replace(/\u0000/g, '')
    managed.current = ''
    this.pushLine(id, managed, line)
  }

  private pushLine(id: string, managed: Managed, line: string): void {
    managed.lines.push(line)
    if (managed.lines.length > MAX_LINES) {
      managed.lines.splice(0, managed.lines.length - MAX_LINES)
    }
    managed.pending.push(line)
    if (managed.flushTimer) return
    managed.flushTimer = setTimeout(() => {
      managed.flushTimer = null
      if (!managed.pending.length) return
      const lines = managed.pending.splice(0)
      this.emit('logs', { id, lines })
    }, FLUSH_MS)
    managed.flushTimer.unref?.()
  }

  private killGroup(pid: number, signal: NodeJS.Signals): void {
    try {
      process.kill(-pid, signal)
    } catch {
      try {
        process.kill(pid, signal)
      } catch {
        // 进程已退出
      }
    }
  }
}
