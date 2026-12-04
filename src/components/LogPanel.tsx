import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import type { ProcessConfig, RuntimeState } from '../../shared/types'
import { statusClass, statusLabel } from '../lib/format'

export type LogLine = {
  id: number
  text: string
  html: string
}

const MAX_RENDER = 2000

function Highlighted({ text, query }: { text: string; query: string }): ReactElement {
  if (!query) return <>{text || '\u00a0'}</>
  const lower = text.toLowerCase()
  const needle = query.toLowerCase()
  const parts: ReactElement[] = []
  let cursor = 0
  let index = lower.indexOf(needle)
  let key = 0
  while (index !== -1) {
    if (index > cursor) parts.push(<span key={key++}>{text.slice(cursor, index)}</span>)
    parts.push(<mark key={key++}>{text.slice(index, index + needle.length)}</mark>)
    cursor = index + needle.length
    index = lower.indexOf(needle, cursor)
  }
  if (cursor < text.length) parts.push(<span key={key++}>{text.slice(cursor)}</span>)
  return <>{parts.length ? parts : '\u00a0'}</>
}

type Props = {
  config?: ProcessConfig
  state?: RuntimeState
  lines: LogLine[]
  autoScroll: boolean
  onToggleAutoScroll: (value: boolean) => void
  onStop: () => void
  onRestart: () => void
  onClear: () => void
}

export function LogPanel({ config, state, lines, autoScroll, onToggleAutoScroll, onStop, onRestart, onClear }: Props) {
  const [search, setSearch] = useState('')
  const bodyRef = useRef<HTMLDivElement>(null)

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    const filtered = query ? lines.filter((line) => line.text.toLowerCase().includes(query)) : lines
    return filtered.length > MAX_RENDER ? filtered.slice(filtered.length - MAX_RENDER) : filtered
  }, [lines, search])

  useEffect(() => {
    if (!autoScroll || search.trim()) return
    const body = bodyRef.current
    if (body) body.scrollTop = body.scrollHeight
  }, [visible, autoScroll, search])

  const handleScroll = (): void => {
    const body = bodyRef.current
    if (!body || !autoScroll) return
    const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 24
    if (!atBottom) onToggleAutoScroll(false)
  }

  const jumpToLatest = (): void => {
    const body = bodyRef.current
    if (body) body.scrollTop = body.scrollHeight
    onToggleAutoScroll(true)
  }

  if (!config) {
    return (
      <section className="log-panel">
        <div className="empty">
          <h3>未选择进程</h3>
          <p>在左侧点击一个进程查看日志</p>
        </div>
      </section>
    )
  }

  const current = state ?? { status: 'stopped' as const }
  const active = current.status === 'running' || current.status === 'starting'

  return (
    <section className="log-panel">
      <div className="log-head">
        <div className="log-title">
          <span className={statusClass(current)} />
          <span>{config.name}</span>
          <span className="log-status">{statusLabel(current)}</span>
        </div>
        <span className="log-command" title={config.command}>
          {config.command}
        </span>
        <div className="log-actions">
          {active ? (
            <>
              <button className="btn btn-sm" onClick={onStop}>
                ■ 停止
              </button>
              <button className="btn btn-sm" onClick={onRestart}>
                ⟳ 重启
              </button>
            </>
          ) : (
            <button className="btn btn-sm btn-start" onClick={onRestart}>
              ▶ 启动
            </button>
          )}
          <button className="btn btn-sm" onClick={onClear}>
            清空
          </button>
        </div>
      </div>

      <div className="log-body" ref={bodyRef} onScroll={handleScroll}>
        {visible.length === 0 ? (
          <div className="log-placeholder">{lines.length === 0 ? '暂无日志，启动进程后这里会实时显示输出' : '没有匹配的日志'}</div>
        ) : search.trim() ? (
          visible.map((line) => (
            <div className="log-line" key={line.id}>
              <Highlighted text={line.text} query={search.trim()} />
            </div>
          ))
        ) : (
          visible.map((line) => <div className="log-line" key={line.id} dangerouslySetInnerHTML={{ __html: line.html }} />)
        )}
      </div>

      <div className="log-footer">
        <button className={`toggle${autoScroll ? ' on' : ''}`} onClick={() => onToggleAutoScroll(!autoScroll)}>
          <span className={`switch${autoScroll ? ' on' : ''}`} />
          自动滚动
        </button>
        {!autoScroll && (
          <button className="btn btn-sm" onClick={jumpToLatest}>
            回到最新
          </button>
        )}
        <span>{lines.length} 行</span>
        <input
          className="search-input"
          placeholder="搜索日志"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
    </section>
  )
}
