import { useState } from 'react'
import type { ProcessConfig, RuntimeState } from '../../shared/types'
import { formatDuration, statusClass, statusLabel } from '../lib/format'

type ItemProps = {
  config: ProcessConfig
  state: RuntimeState
  selected: boolean
  now: number
  onSelect: () => void
  onStart: () => void
  onStop: () => void
  onRestart: () => void
  onEdit: () => void
  onDelete: () => void
}

function ProcessItem({
  config,
  state,
  selected,
  now,
  onSelect,
  onStart,
  onStop,
  onRestart,
  onEdit,
  onDelete
}: ItemProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const active = state.status === 'running' || state.status === 'starting'
  const busy = state.status === 'stopping'
  const timeText =
    state.status === 'running' && state.startedAt ? formatDuration(state.startedAt, now) : statusLabel(state)

  return (
    <div className={`process-item${selected ? ' selected' : ''}`} onClick={onSelect}>
      <div className="process-head">
        <span className={statusClass(state)} />
        <span className="process-name">{config.name}</span>
        <span className="process-time">{timeText}</span>
      </div>
      <div className="process-path" title={config.cwd}>
        {config.cwd}
      </div>
      <div className="process-command" title={config.command}>
        {config.command}
      </div>
      {(state.pid !== undefined || (state.ports && state.ports.length > 0)) && (
        <div className="process-ports">
          {state.pid !== undefined && (
            <span className="port-chip process-pid" title="进程 ID">
              PID: {state.pid}
            </span>
          )}
          {state.ports?.map((port) => (
            <span key={port} className="port-chip" title="监听端口">
              :{port}
            </span>
          ))}
        </div>
      )}
      {state.error && <div className="process-error">{state.error}</div>}
      <div className="process-actions" onClick={(event) => event.stopPropagation()}>
        {active ? (
          <>
            <button className="btn btn-sm" onClick={onStop} disabled={busy}>
              ■ 停止
            </button>
            <button className="btn btn-sm" onClick={onRestart} disabled={busy}>
              ⟳ 重启
            </button>
          </>
        ) : (
          <button className="btn btn-sm btn-start" onClick={onStart} disabled={busy}>
            ▶ 启动
          </button>
        )}
        <div className="menu-wrap">
          <button className="btn btn-sm btn-icon" onClick={() => setMenuOpen((open) => !open)}>
            ⋯
          </button>
          {menuOpen && (
            <>
              <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
              <div className="menu">
                <button
                  onClick={() => {
                    setMenuOpen(false)
                    onEdit()
                  }}
                >
                  编辑
                </button>
                <button
                  className="danger"
                  onClick={() => {
                    setMenuOpen(false)
                    onDelete()
                  }}
                >
                  删除
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

type Props = {
  configs: ProcessConfig[]
  states: Record<string, RuntimeState>
  selectedId: string | null
  now: number
  onSelect: (id: string) => void
  onStart: (id: string) => void
  onStop: (id: string) => void
  onRestart: (id: string) => void
  onEdit: (config: ProcessConfig) => void
  onDelete: (config: ProcessConfig) => void
  onAdd: () => void
}

export function ProcessList({
  configs,
  states,
  selectedId,
  now,
  onSelect,
  onStart,
  onStop,
  onRestart,
  onEdit,
  onDelete,
  onAdd
}: Props) {
  const runningCount = configs.filter((config) => {
    const status = states[config.id]?.status
    return status === 'running' || status === 'starting'
  }).length

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <span>进程（{configs.length}）</span>
        <span>运行中 {runningCount}</span>
      </div>
      <div className="process-list">
        {configs.length === 0 ? (
          <div className="sidebar-empty">
            <p>还没有进程</p>
            <button className="btn btn-sm" onClick={onAdd}>
              + 添加第一个进程
            </button>
          </div>
        ) : (
          configs.map((config) => (
            <ProcessItem
              key={config.id}
              config={config}
              state={states[config.id] ?? { status: 'stopped' }}
              selected={config.id === selectedId}
              now={now}
              onSelect={() => onSelect(config.id)}
              onStart={() => onStart(config.id)}
              onStop={() => onStop(config.id)}
              onRestart={() => onRestart(config.id)}
              onEdit={() => onEdit(config)}
              onDelete={() => onDelete(config)}
            />
          ))
        )}
      </div>
      <div className="sidebar-foot">关闭窗口后应用仍在菜单栏运行</div>
    </aside>
  )
}
