import { Fragment, useEffect, useRef, useState, type DragEvent } from 'react'
import type { OpenWithApp, ProcessConfig, RuntimeState } from '../../shared/types'
import { formatDuration, formatMemory, statusClass, statusLabel } from '../lib/format'
import { getDragPlacement, type DragTarget } from '../lib/process-drag'

const DRAG_TYPE = 'application/x-process-id'
const SCROLL_EDGE = 32
const SCROLL_STEP = 8

type StatusFilter = 'all' | 'running' | 'stopped'

type ItemProps = {
  config: ProcessConfig
  state: RuntimeState
  selected: boolean
  now: number
  showHandle: boolean
  canDrag: boolean
  dragSlot: boolean
  inSourceSlot: boolean
  slotHeight: number | null
  onDragStart: (event: DragEvent<HTMLSpanElement>) => void
  onDragEnd: () => void
  onSelect: () => void
  onStart: () => void
  onStop: () => void
  onRestart: () => void
  onEdit: () => void
  onDuplicate: () => void
  onOpenWith: (appId: string) => void
  openWithApps: OpenWithApp[]
  onDelete: () => void
}

function ProcessItem({
  config,
  state,
  selected,
  now,
  showHandle,
  canDrag,
  dragSlot,
  inSourceSlot,
  slotHeight,
  onDragStart,
  onDragEnd,
  onSelect,
  onStart,
  onStop,
  onRestart,
  onEdit,
  onDuplicate,
  onOpenWith,
  openWithApps,
  onDelete
}: ItemProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [submenuOpen, setSubmenuOpen] = useState(false)
  const [submenuPos, setSubmenuPos] = useState<{ top: number; left: number } | null>(null)
  const submenuTriggerRef = useRef<HTMLButtonElement>(null)
  const closeMenu = (): void => {
    setMenuOpen(false)
    setSubmenuOpen(false)
  }

  useEffect(() => {
    if (!selected) {
      setMenuOpen(false)
      setSubmenuOpen(false)
    }
  }, [selected])

  // 子菜单使用 fixed 定位，避免被进程列表的滚动容器裁剪
  const openSubmenu = (): void => {
    const rect = submenuTriggerRef.current?.getBoundingClientRect()
    if (!rect) return
    const width = 170
    const height = openWithApps.length * 28 + 8
    let left = rect.right
    if (left + width > window.innerWidth - 8) left = Math.max(8, rect.left - width)
    let top = rect.top - 5
    if (top + height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - height - 8)
    setSubmenuPos({ top, left })
    setSubmenuOpen(true)
  }

  useEffect(() => {
    if (!submenuOpen) return
    const close = (): void => setSubmenuOpen(false)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [submenuOpen])
  const active = state.status === 'running' || state.status === 'starting'
  const busy = state.status === 'stopping'
  const timeText =
    state.status === 'running' && state.startedAt ? formatDuration(state.startedAt, now) : statusLabel(state)
  const classes = ['process-item']
  if (selected && !dragSlot) classes.push('selected')
  if (dragSlot) classes.push('drag-slot')

  return (
    <div
      className={classes.join(' ')}
      data-process-id={config.id}
      onClick={onSelect}
      aria-hidden={dragSlot ? true : undefined}
      style={dragSlot && slotHeight !== null ? { height: slotHeight } : undefined}
    >
      {dragSlot && inSourceSlot && <div className="drag-placeholder drag-placeholder-in-slot" aria-hidden="true" />}
      {showHandle && (
        <span
          className={`drag-block${canDrag ? '' : ' disabled'}`}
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
      <div className="process-content">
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
        {(state.pid !== undefined || (state.ports && state.ports.length > 0) || state.cpu !== undefined || state.mem !== undefined) && (
          <div className="process-ports">
            {state.pid !== undefined && (
              <span className="port-chip process-pid" title="进程 ID">
                PID: {state.pid}
              </span>
            )}
            {state.cpu !== undefined && (
              <span className="port-chip" title="进程组 CPU 用量">
                CPU: {state.cpu.toFixed(1)}%
              </span>
            )}
            {state.mem !== undefined && (
              <span className="port-chip" title="进程组内存用量（RSS）">
                RSS: {formatMemory(state.mem)}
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
            <button className="btn btn-sm" onClick={onStart} disabled={busy}>
              ▶ 启动
            </button>
          )}
          <div className="menu-wrap">
            <button className="btn btn-sm btn-icon" onClick={() => setMenuOpen((open) => !open)}>
              ⋯
            </button>
            {menuOpen && (
              <>
                <div className="menu-backdrop" onClick={closeMenu} />
                <div className="menu">
                  <button
                    onClick={() => {
                      closeMenu()
                      onEdit()
                    }}
                  >
                    <span className="menu-icon" aria-hidden="true">✎</span>
                    编辑
                  </button>
                  <button
                    onClick={() => {
                      closeMenu()
                      onDuplicate()
                    }}
                  >
                    <span className="menu-icon" aria-hidden="true">⧉</span>
                    复制
                  </button>
                  {openWithApps.length > 0 && (
                    <div
                      className="menu-sub"
                      onMouseEnter={openSubmenu}
                      onMouseLeave={() => setSubmenuOpen(false)}
                    >
                      <button
                        ref={submenuTriggerRef}
                        aria-haspopup="menu"
                        aria-expanded={submenuOpen}
                        onClick={() => (submenuOpen ? setSubmenuOpen(false) : openSubmenu())}
                      >
                        <span className="menu-icon" aria-hidden="true">↗</span>
                        打开方式
                        <span className="menu-arrow" aria-hidden="true">
                          ▸
                        </span>
                      </button>
                      {submenuOpen && submenuPos && (
                        <div
                          className="menu-submenu"
                          role="menu"
                          aria-label="打开方式"
                          style={{ top: submenuPos.top, left: submenuPos.left }}
                        >
                          {openWithApps.map((item) => (
                            <button
                              key={item.id}
                              role="menuitem"
                              onClick={() => {
                                closeMenu()
                                onOpenWith(item.id)
                              }}
                            >
                              {item.icon ? (
                                <img className="app-icon" src={item.icon} alt="" />
                              ) : (
                                <span className="app-icon app-icon-fallback" aria-hidden="true">
                                  {item.label.slice(0, 1)}
                                </span>
                              )}
                              {item.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <button
                    className="danger"
                    onClick={() => {
                      closeMenu()
                      onDelete()
                    }}
                  >
                    <span className="menu-icon" aria-hidden="true">
                      <svg
                        viewBox="0 0 16 16"
                        width="13"
                        height="13"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M3 4.5h10" />
                        <path d="M6.5 4.5V3h3v1.5" />
                        <path d="M4.5 4.5l.6 8h5.8l.6-8" />
                        <path d="M6.7 6.8v3.4M9.3 6.8v3.4" />
                      </svg>
                    </span>
                    删除
                  </button>
                </div>
              </>
            )}
          </div>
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
  onSelect: (id: string | null) => void
  onStart: (id: string) => void
  onStop: (id: string) => void
  onRestart: (id: string) => void
  onEdit: (config: ProcessConfig) => void
  onDuplicate: (config: ProcessConfig) => void
  onOpenWith: (appId: string, config: ProcessConfig) => void
  openWithApps: OpenWithApp[]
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
  onDuplicate,
  onOpenWith,
  openWithApps,
  onDelete,
  onAdd,
  onReorder
}: Props) {
  const listRef = useRef<HTMLDivElement>(null)
  const dragSourceRef = useRef<string | null>(null)
  const dropTargetRef = useRef<DragTarget | null>(null)
  const pointerYRef = useRef(0)
  const frameRef = useRef<number | null>(null)
  const previewRef = useRef<HTMLElement | null>(null)
  const [dragSourceId, setDragSourceId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DragTarget | null>(null)
  const [dragHeight, setDragHeight] = useState<number | null>(null)
  const [filter, setFilter] = useState<StatusFilter>('all')

  const isRunning = (id: string): boolean => {
    const status = states[id]?.status
    return status === 'running' || status === 'starting'
  }

  const runningCount = configs.filter((config) => isRunning(config.id)).length
  const stoppedCount = configs.length - runningCount
  const visibleConfigs = configs.filter((config) => {
    if (filter === 'all') return true
    return filter === 'running' ? isRunning(config.id) : !isRunning(config.id)
  })
  const filters: Array<{ key: StatusFilter; label: string; count: number }> = [
    { key: 'all', label: '全部', count: configs.length },
    { key: 'running', label: '运行中', count: runningCount },
    { key: 'stopped', label: '已停止', count: stoppedCount }
  ]

  const ids = visibleConfigs.map((config) => config.id)
  const placement = dragSourceId ? getDragPlacement(ids, dragSourceId, dropTarget) : null

  const updateDropTarget = (target: DragTarget | null): void => {
    const current = dropTargetRef.current
    if (current?.id === target?.id && current?.position === target?.position) return
    dropTargetRef.current = target
    setDropTarget(target)
  }

  const targetFromPoint = (clientY: number): DragTarget | null => {
    const list = listRef.current
    const sourceId = dragSourceRef.current
    if (!list || !sourceId) return null

    // 指针位于当前占位框内时保持目标，避免占位推挤卡片导致目标反复跳动
    const placeholder = list.querySelector<HTMLElement>('.drag-placeholder')
    if (placeholder) {
      const rect = placeholder.getBoundingClientRect()
      if (clientY >= rect.top && clientY <= rect.bottom) return dropTargetRef.current
    }

    const items = Array.from(list.querySelectorAll<HTMLElement>('.process-item'))
    const sourceItem = items.find((item) => item.dataset.processId === sourceId)
    if (sourceItem) {
      const rect = sourceItem.getBoundingClientRect()
      if (clientY >= rect.top && clientY <= rect.bottom) {
        return { id: sourceId, position: 'before' }
      }
    }

    const cards = items.filter((item) => item.dataset.processId && item.dataset.processId !== sourceId)
    if (cards.length === 0) return { id: sourceId, position: 'before' }

    for (const card of cards) {
      const id = card.dataset.processId
      if (!id) continue
      const rect = card.getBoundingClientRect()
      if (clientY < rect.top) return { id, position: 'before' }
      if (clientY <= rect.bottom) {
        return { id, position: clientY < rect.top + rect.height / 2 ? 'before' : 'after' }
      }
    }

    const last = cards[cards.length - 1]
    const lastId = last.dataset.processId
    return lastId ? { id: lastId, position: 'after' } : null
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

  const removePreview = (): void => {
    previewRef.current?.remove()
    previewRef.current = null
  }

  const clearDrag = (): void => {
    dragSourceRef.current = null
    stopScroll()
    updateDropTarget(null)
    removePreview()
    setDragSourceId(null)
    setDragHeight(null)
  }

  useEffect(() => {
    return () => {
      stopScroll()
      removePreview()
    }
  }, [])

  useEffect(() => {
    if (!dragSourceId) return
    if (!configs.some((config) => config.id === dragSourceId)) {
      // 拖动期间源进程被删除时会话可能收不到 dragend，主动清理滚动与占位
      clearDrag()
      return
    }
    const target = dropTargetRef.current
    if (target && !configs.some((config) => config.id === target.id)) {
      // 目标已被删除时撤销目标占位，保留源空白供继续拖动
      updateDropTarget(null)
    }
  }, [configs, dragSourceId])

  useEffect(() => {
    if (!dragSourceId || !reordering) return
    // 保存锁生效时终止当前拖动会话
    clearDrag()
  }, [reordering, dragSourceId])

  useEffect(() => {
    if (!dragSourceId) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') clearDrag()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [dragSourceId])

  const handleDragStart = (id: string, event: DragEvent<HTMLSpanElement>): void => {
    if (reordering) {
      event.preventDefault()
      return
    }
    const card = event.currentTarget.closest<HTMLElement>('.process-item')
    const rect = card?.getBoundingClientRect()
    if (card && rect) {
      const preview = card.cloneNode(true) as HTMLElement
      preview.removeAttribute('data-process-id')
      preview.setAttribute('aria-hidden', 'true')
      preview.style.position = 'fixed'
      preview.style.top = '-10000px'
      preview.style.left = '-10000px'
      preview.style.width = `${rect.width}px`
      preview.style.height = `${rect.height}px`
      preview.style.margin = '0'
      preview.style.pointerEvents = 'none'
      preview.querySelectorAll<HTMLElement>('button, a, input, [tabindex]').forEach((node) => {
        node.setAttribute('tabindex', '-1')
      })
      document.body.appendChild(preview)
      previewRef.current = preview
      const offsetX = Math.max(0, Math.min(rect.width, event.clientX - rect.left))
      const offsetY = Math.max(0, Math.min(rect.height, event.clientY - rect.top))
      event.dataTransfer.setDragImage(preview, offsetX, offsetY)
      setDragHeight(rect.height)
    } else {
      setDragHeight(null)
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
    updateDropTarget(targetFromPoint(event.clientY))
    ensureScroll()
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    if (!dragSourceRef.current) return
    const next = event.relatedTarget as Node | null
    if (next && event.currentTarget.contains(next)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const stillInside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom
    if (stillInside) return
    stopScroll()
    updateDropTarget(null)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    const sourceId = dragSourceRef.current
    if (!sourceId) return
    event.preventDefault()
    if (reordering) {
      clearDrag()
      return
    }
    const currentIds = visibleConfigs.map((config) => config.id)
    const target = dropTargetRef.current ?? targetFromPoint(event.clientY)
    const next = getDragPlacement(currentIds, sourceId, target)
    const changed = next ? next.orderedIds.some((id, index) => id !== currentIds[index]) : false
    clearDrag()
    if (!next || !changed) return
    if (filter === 'all') {
      onReorder(next.orderedIds)
      return
    }
    // 筛选状态下仅调整可见进程的相对顺序，再合并回完整顺序
    const visibleIds = new Set(currentIds)
    const queue = [...next.orderedIds]
    onReorder(configs.map((config) => (visibleIds.has(config.id) ? (queue.shift() ?? config.id) : config.id)))
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <span className="sidebar-title">进程：</span>
        <div className="sidebar-filters" role="group" aria-label="按状态筛选进程">
          {filters.map((item, index) => (
            <Fragment key={item.key}>
              {index > 0 && (
                <span className="filter-divider" aria-hidden="true">
                  |
                </span>
              )}
              <button
                className={`filter-tab${filter === item.key ? ' active' : ''}`}
                aria-pressed={filter === item.key}
                onClick={() => setFilter(item.key)}
              >
                {item.label}({item.count})
              </button>
            </Fragment>
          ))}
        </div>
      </div>
      <div
        className="process-list"
        ref={listRef}
        onClick={(event) => {
          if (event.target === event.currentTarget) onSelect(null)
        }}
        onDragEnter={handleDragOver}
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
        ) : visibleConfigs.length === 0 ? (
          <div className="sidebar-empty">
            <p>当前状态下暂无进程</p>
          </div>
        ) : (
          <>
            {visibleConfigs.map((config, index) => (
              <Fragment key={config.id}>
                {placement && !placement.inSourceSlot && placement.placeholderIndex === index && (
                  <div
                    className="drag-placeholder"
                    style={dragHeight !== null ? { height: dragHeight } : undefined}
                    aria-hidden="true"
                  />
                )}
                <ProcessItem
                  config={config}
                  state={states[config.id] ?? { status: 'stopped' }}
                  selected={config.id === selectedId}
                  now={now}
                  showHandle={visibleConfigs.length > 1 || dragSourceId === config.id}
                  canDrag={!reordering}
                  dragSlot={dragSourceId === config.id}
                  inSourceSlot={dragSourceId === config.id && placement?.inSourceSlot === true}
                  slotHeight={dragHeight}
                  onDragStart={(event) => handleDragStart(config.id, event)}
                  onDragEnd={clearDrag}
                  onSelect={() => onSelect(config.id)}
                  onStart={() => onStart(config.id)}
                  onStop={() => onStop(config.id)}
                  onRestart={() => onRestart(config.id)}
                  onEdit={() => onEdit(config)}
                  onDuplicate={() => onDuplicate(config)}
                  onOpenWith={(appId) => onOpenWith(appId, config)}
                  openWithApps={openWithApps}
                  onDelete={() => onDelete(config)}
                />
              </Fragment>
            ))}
            {placement && !placement.inSourceSlot && placement.placeholderIndex === visibleConfigs.length && (
              <div
                className="drag-placeholder"
                style={dragHeight !== null ? { height: dragHeight } : undefined}
                aria-hidden="true"
              />
            )}
          </>
        )}
      </div>
      <div className="sidebar-foot">关闭窗口后应用仍在菜单栏运行</div>
    </aside>
  )
}
