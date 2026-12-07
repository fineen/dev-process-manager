import { useEffect, useRef, useState, type DragEvent } from 'react'
import type { ProcessConfig, RuntimeState } from '../../shared/types'
import { formatDuration, statusClass, statusLabel } from '../lib/format'
import { moveProcess, type MovePosition } from '../lib/process-order'

const DRAG_TYPE = 'application/x-process-id'
const SCROLL_EDGE = 32
const SCROLL_STEP = 8

type DropTarget = { id: string; position: MovePosition }

type ItemProps = {
  config: ProcessConfig
  state: RuntimeState
  selected: boolean
  now: number
  showHandle: boolean
  canDrag: boolean
  dragging: boolean
  dropPosition: MovePosition | null
  onDragStart: (event: DragEvent<HTMLSpanElement>) => void
  onDragEnd: () => void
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
  showHandle,
  canDrag,
  dragging,
  dropPosition,
  onDragStart,
  onDragEnd,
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
  const classes = ['process-item']
  if (selected) classes.push('selected')
  if (dragging) classes.push('drag-source')
  if (dropPosition) classes.push(`drop-${dropPosition}`)

  return (
    <div className={classes.join(' ')} data-process-id={config.id} onClick={onSelect}>
      <div className="process-head">
        {showHandle && (
          <span
            className={`drag-handle${canDrag ? '' : ' disabled'}`}
            draggable={canDrag}
            title="拖动排序"
            aria-label="拖动排序"
            aria-disabled={!canDrag}
            role="button"
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onClick={(event) => event.stopPropagation()}
          >
            ⠿
          </span>
        )}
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
  reordering: boolean
  onSelect: (id: string) => void
  onStart: (id: string) => void
  onStop: (id: string) => void
  onRestart: (id: string) => void
  onEdit: (config: ProcessConfig) => void
  onDelete: (config: ProcessConfig) => void
  onAdd: () => void
  onReorder: (ids: string[]) => void
}

export function ProcessList({
  configs,
  states,
  selectedId,
  now,
  reordering,
  onSelect,
  onStart,
  onStop,
  onRestart,
  onEdit,
  onDelete,
  onAdd,
  onReorder
}: Props) {
  const listRef = useRef<HTMLDivElement>(null)
  const dragSourceRef = useRef<string | null>(null)
  const dropTargetRef = useRef<DropTarget | null>(null)
  const pointerYRef = useRef(0)
  const frameRef = useRef<number | null>(null)
  const [dragSourceId, setDragSourceId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)

  const runningCount = configs.filter((config) => {
    const status = states[config.id]?.status
    return status === 'running' || status === 'starting'
  }).length

  const updateDropTarget = (target: DropTarget | null): void => {
    const current = dropTargetRef.current
    if (current?.id === target?.id && current?.position === target?.position) return
    dropTargetRef.current = target
    setDropTarget(target)
  }

  const targetFromPoint = (clientY: number): DropTarget | null => {
    const list = listRef.current
    if (!list) return null
    const items = Array.from(list.querySelectorAll<HTMLElement>('.process-item'))
    if (items.length === 0) return null
    const first = items[0]
    const last = items[items.length - 1]
    const firstRect = first.getBoundingClientRect()
    if (clientY < firstRect.top) {
      return first.dataset.processId ? { id: first.dataset.processId, position: 'before' } : null
    }
    for (const item of items) {
      const rect = item.getBoundingClientRect()
      if (clientY < rect.top || clientY > rect.bottom) continue
      const id = item.dataset.processId
      if (!id) continue
      return { id, position: clientY < rect.top + rect.height / 2 ? 'before' : 'after' }
    }
    const lastRect = last.getBoundingClientRect()
    if (clientY > lastRect.bottom && last.dataset.processId) {
      return { id: last.dataset.processId, position: 'after' }
    }
    return null
  }

  const stopScroll = (): void => {
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
  }

  const scrollStep = (): void => {
    const list = listRef.current
    if (!dragSourceRef.current || !list) {
      frameRef.current = null
      return
    }
    const rect = list.getBoundingClientRect()
    const y = pointerYRef.current
    let delta = 0
    if (y < rect.top + SCROLL_EDGE) delta = -SCROLL_STEP
    else if (y > rect.bottom - SCROLL_EDGE) delta = SCROLL_STEP
    if (delta !== 0) {
      const max = Math.max(0, list.scrollHeight - list.clientHeight)
      const next = Math.max(0, Math.min(max, list.scrollTop + delta))
      if (next !== list.scrollTop) {
        list.scrollTop = next
        updateDropTarget(targetFromPoint(y))
      }
    }
    frameRef.current = window.requestAnimationFrame(scrollStep)
  }

  const ensureScroll = (): void => {
    if (frameRef.current === null) frameRef.current = window.requestAnimationFrame(scrollStep)
  }

  const clearDrag = (): void => {
    dragSourceRef.current = null
    stopScroll()
    updateDropTarget(null)
    setDragSourceId(null)
  }

  useEffect(() => stopScroll, [])

  useEffect(() => {
    if (!dragSourceId) return
    if (configs.some((config) => config.id === dragSourceId)) return
    // 拖动期间源进程被删除时会话可能收不到 dragend，主动清理滚动与插入指示
    clearDrag()
  }, [configs, dragSourceId])

  const handleDragStart = (id: string, event: DragEvent<HTMLSpanElement>): void => {
    if (reordering) {
      event.preventDefault()
      return
    }
    dragSourceRef.current = id
    setDragSourceId(id)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(DRAG_TYPE, id)
    event.stopPropagation()
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (!dragSourceRef.current) return
    if (!Array.from(event.dataTransfer.types).includes(DRAG_TYPE)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    pointerYRef.current = event.clientY
    const item = (event.target as HTMLElement).closest<HTMLElement>('.process-item')
    const id = item?.dataset.processId
    if (id) {
      const rect = item.getBoundingClientRect()
      const position: MovePosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
      updateDropTarget({ id, position })
    } else {
      updateDropTarget(targetFromPoint(event.clientY))
    }
    ensureScroll()
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    if (!dragSourceRef.current) return
    const next = event.relatedTarget as Node | null
    if (next && event.currentTarget.contains(next)) return
    stopScroll()
    updateDropTarget(null)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    const sourceId = dragSourceRef.current
    if (!sourceId) return
    event.preventDefault()
    const target = dropTargetRef.current ?? targetFromPoint(event.clientY)
    const ids = configs.map((config) => config.id)
    clearDrag()
    if (!target) return
    const next = moveProcess(ids, sourceId, target.id, target.position)
    if (next.some((id, index) => id !== ids[index])) onReorder(next)
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <span>进程（{configs.length}）</span>
        <span>运行中 {runningCount}</span>
      </div>
      <div
        className="process-list"
        ref={listRef}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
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
              showHandle={configs.length > 1}
              canDrag={!reordering}
              dragging={dragSourceId === config.id}
              dropPosition={dropTarget?.id === config.id ? dropTarget.position : null}
              onDragStart={(event) => handleDragStart(config.id, event)}
              onDragEnd={clearDrag}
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
