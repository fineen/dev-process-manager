import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { StringDecoder } from 'node:string_decoder'
import type { ProcessConfig, RuntimeState } from '../shared/types'

const MAX_LINES = 5000
const FLUSH_MS = 100
const STOP_TIMEOUT_MS = 5000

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

export class ProcessManager extends EventEmitter {
  private items = new Map<string, Managed>()

  constructor(private readonly shell: Shell = defaultShell) {
    super()
  }

  start(config: ProcessConfig): StartResult {
    const existing = this.items.get(config.id)
    if (existing?.child) return { ok: true }

    const command = config.command.trim()
    if (!command) return this.fail(config.id, '启动命令为空')
    if (!existsSync(config.cwd)) return this.fail(config.id, `工作目录不存在：${config.cwd}`)

    const managed = this.ensure(config.id)
    managed.stopRequested = false
    managed.current = ''
    managed.outDecoder = new StringDecoder('utf8')
    managed.errDecoder = new StringDecoder('utf8')
    managed.state = { status: 'starting', startedAt: Date.now() }
    this.emitState(config.id)

    let child: ChildProcess
    try {
      child = spawn(this.shell.path, this.shell.args(command), {
        cwd: config.cwd,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, FORCE_COLOR: '1', TERM: 'xterm-256color' }
      })
    } catch (err) {
      return this.fail(config.id, `启动失败：${(err as Error).message}`)
    }

    managed.child = child

    child.on('spawn', () => {
      if (managed.child !== child) return
      managed.state = { status: 'running', pid: child.pid, startedAt: managed.state.startedAt ?? Date.now() }
      this.emitState(config.id)
    })

    child.stdout?.on('data', (chunk: Buffer) => this.consume(config.id, managed, 'out', chunk))
    child.stderr?.on('data', (chunk: Buffer) => this.consume(config.id, managed, 'err', chunk))

    child.on('error', (err) => {
      this.pushLine(config.id, managed, `[启动失败] ${err.message}`)
      managed.child = null
      managed.state = { status: 'crashed', error: err.message, startedAt: managed.state.startedAt }
      this.emitState(config.id)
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
    managed.lines = []
    managed.pending = []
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

  async dispose(): Promise<void> {
    await this.stopAll()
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
