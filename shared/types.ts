export type ProcessConfig = {
  id: string
  name: string
  cwd: string
  command: string
  env?: Record<string, string>
  createdAt: number
  order: number
}

export type RuntimeStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'crashed'

export type RuntimeState = {
  status: RuntimeStatus
  pid?: number
  startedAt?: number
  exitCode?: number
  error?: string
  ports?: number[]
  /** 进程组 CPU 百分比之和 */
  cpu?: number
  /** 进程组 RSS 内存，单位字节 */
  mem?: number
}

export type PgidRecord = {
  id: string
  pgid: number
  command: string
}

export type Settings = {
  version: 1
  processes: ProcessConfig[]
  lastRunningIds: string[]
  lastPgids: PgidRecord[]
  ui: {
    selectedId?: string
    autoScroll: boolean
  }
}

export type ProcessInput = {
  name: string
  cwd: string
  command: string
  env?: Record<string, string>
}

export type OpenWithKind = 'finder' | 'terminal' | 'editor'

export type OpenWithApp = {
  id: string
  label: string
  kind: OpenWithKind
  /** 应用图标（data URL），取不到时为 undefined */
  icon?: string
}

export type Result = { ok: true } | { ok: false; error: string }

export type ListResult = {
  configs: ProcessConfig[]
  states: Record<string, RuntimeState>
  ui: Settings['ui']
  warning?: string
}

export type StatePayload = { id: string; state: RuntimeState }
export type LogPayload = { id: string; lines: string[]; reset?: boolean }

export type Api = {
  list: () => Promise<ListResult>
  create: (input: ProcessInput) => Promise<Result>
  update: (id: string, input: ProcessInput) => Promise<Result>
  remove: (id: string) => Promise<Result>
  reorder: (ids: string[]) => Promise<Result>
  start: (id: string) => Promise<Result>
  stop: (id: string) => Promise<Result>
  restart: (id: string) => Promise<Result>
  startAll: () => Promise<Result>
  stopAll: () => Promise<Result>
  restartAll: () => Promise<Result>
  getLogs: (id: string) => Promise<string[]>
  clearLogs: (id: string) => Promise<void>
  updateUi: (ui: Partial<Settings['ui']>) => Promise<void>
  selectDirectory: () => Promise<string | null>
  listOpenWith: () => Promise<OpenWithApp[]>
  openWith: (appId: string, directory: string) => Promise<Result>
  openExternal: (url: string) => Promise<Result>
  onState: (cb: (payload: StatePayload) => void) => () => void
  onLogs: (cb: (payload: LogPayload) => void) => () => void
}
