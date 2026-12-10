import { useCallback, useEffect, useRef, useState } from 'react'
import type { OpenWithApp, ProcessConfig, Result, RuntimeState } from '../shared/types'
import { LogPanel, type LogLine } from './components/LogPanel'
import { ProcessDialog } from './components/ProcessDialog'
import { ProcessList } from './components/ProcessList'
import { Toolbar } from './components/Toolbar'
import { ansiToHtml } from './lib/ansi'

const MAX_BUFFER = 5000

type DialogState = { mode: 'create'; process?: ProcessConfig } | { mode: 'edit'; process: ProcessConfig }

export default function App() {
  const [configs, setConfigs] = useState<ProcessConfig[]>([])
  const [states, setStates] = useState<Record<string, RuntimeState>>({})
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [logs, setLogs] = useState<Record<string, LogLine[]>>({})
  const [autoScroll, setAutoScroll] = useState(true)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | undefined>()
  const [now, setNow] = useState(() => Date.now())
  const [reordering, setReordering] = useState(false)
  const [openWithApps, setOpenWithApps] = useState<OpenWithApp[]>([])

  const lineId = useRef(0)
  const toastTimer = useRef<number | null>(null)
  const reorderLock = useRef(false)

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 4000)
  }, [])

  const toLines = useCallback(
    (texts: string[]): LogLine[] =>
      texts.map((text) => {
        lineId.current += 1
        return { id: lineId.current, text, html: ansiToHtml(text) }
      }),
    []
  )

  const refresh = useCallback(async () => {
    const data = await window.api.list()
    setConfigs(data.configs)
    setStates(data.states)
    setWarning(data.warning)
    setSelectedId((current) => {
      if (current && data.configs.some((config) => config.id === current)) return current
      const preferred = data.ui.selectedId
      if (preferred && data.configs.some((config) => config.id === preferred)) return preferred
      return data.configs[0]?.id ?? null
    })
    return data
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    let cancelled = false
    void window.api
      .listOpenWith()
      .then((apps) => {
        if (!cancelled) setOpenWithApps(apps)
      })
      .catch(() => {
        // 探测失败时不展示“打开方式”菜单
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const offState = window.api.onState(({ id, state }) => {
      setStates((previous) => ({ ...previous, [id]: state }))
    })
    const offLogs = window.api.onLogs(({ id, lines, reset }) => {
      setLogs((previous) => {
        const existing = reset ? [] : previous[id] ?? []
        const next = existing.concat(toLines(lines))
        if (next.length > MAX_BUFFER) next.splice(0, next.length - MAX_BUFFER)
        return { ...previous, [id]: next }
      })
    })
    return () => {
      offState()
      offLogs()
    }
  }, [toLines])

  useEffect(() => {
    if (!selectedId) return
    let cancelled = false
    void window.api.getLogs(selectedId).then((texts) => {
      if (cancelled) return
      setLogs((previous) => ({ ...previous, [selectedId]: toLines(texts) }))
    })
    return () => {
      cancelled = true
    }
  }, [selectedId, toLines])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000)
    return () => window.clearInterval(timer)
  }, [])

  const run = async (action: () => Promise<Result>): Promise<void> => {
    const result = await action()
    if (!result.ok) showToast(result.error)
    await refresh()
  }

  const select = (id: string): void => {
    setSelectedId(id)
    void window.api.updateUi({ selectedId: id })
  }

  const toggleAutoScroll = (value: boolean): void => {
    setAutoScroll(value)
    void window.api.updateUi({ autoScroll: value })
  }

  const clearLogs = async (id: string): Promise<void> => {
    await window.api.clearLogs(id)
    setLogs((previous) => ({ ...previous, [id]: [] }))
  }

  const deleteProcess = async (process: ProcessConfig): Promise<void> => {
    if (!window.confirm(`删除进程「${process.name}」？正在运行时会被先停止。`)) return
    await run(() => window.api.remove(process.id))
    setLogs((previous) => {
      const next = { ...previous }
      delete next[process.id]
      return next
    })
  }

  const openWith = async (appId: string, process: ProcessConfig): Promise<void> => {
    const result = await window.api.openWith(appId, process.cwd)
    if (!result.ok) showToast(result.error)
  }

  const handleSaved = async (created: boolean): Promise<void> => {
    setDialog(null)
    const data = await refresh()
    if (created) {
      const last = data.configs[data.configs.length - 1]
      if (last) select(last.id)
    }
  }

  const handleReorder = useCallback(
    async (ids: string[]): Promise<void> => {
      if (reorderLock.current) return
      reorderLock.current = true
      setReordering(true)
      try {
        const result = await window.api.reorder(ids)
        if (!result.ok) {
          showToast(result.error)
          try {
            await refresh()
          } catch {
            // 刷新失败时保留当前列表，下次刷新继续使用主进程数据
          }
          return
        }
        try {
          await refresh()
        } catch {
          showToast('排序已保存，刷新列表失败，请重试')
        }
      } catch {
        showToast('保存排序失败，请重试')
        try {
          await refresh()
        } catch {
          // 刷新失败时保留当前列表
        }
      } finally {
        reorderLock.current = false
        setReordering(false)
      }
    },
    [refresh, showToast]
  )

  const selectedConfig = configs.find((config) => config.id === selectedId)

  return (
    <div className="app">
      <Toolbar
        onAdd={() => setDialog({ mode: 'create' })}
        onStartAll={() => void run(() => window.api.startAll())}
        onStopAll={() => void run(() => window.api.stopAll())}
        onRestartAll={() => void run(() => window.api.restartAll())}
      />

      {warning && <div className="warning-bar">{warning}</div>}

      <div className="main">
        <ProcessList
          configs={configs}
          states={states}
          selectedId={selectedId}
          now={now}
          reordering={reordering}
          onSelect={select}
          onStart={(id) => {
            select(id)
            void run(() => window.api.start(id))
          }}
          onStop={(id) => void run(() => window.api.stop(id))}
          onRestart={(id) => {
            select(id)
            void run(() => window.api.restart(id))
          }}
          onEdit={(process) => setDialog({ mode: 'edit', process })}
          onDuplicate={(process) =>
            setDialog({ mode: 'create', process: { ...process, name: `${process.name} 副本` } })
          }
          onOpenWith={(appId, process) => void openWith(appId, process)}
          openWithApps={openWithApps}
          onDelete={(process) => void deleteProcess(process)}
          onAdd={() => setDialog({ mode: 'create' })}
          onReorder={(ids) => void handleReorder(ids)}
        />

        <LogPanel
          config={selectedConfig}
          state={selectedId ? states[selectedId] : undefined}
          lines={selectedId ? logs[selectedId] ?? [] : []}
          autoScroll={autoScroll}
          onToggleAutoScroll={toggleAutoScroll}
          onStop={() => selectedId && void run(() => window.api.stop(selectedId))}
          onRestart={() => selectedId && void run(() => window.api.restart(selectedId))}
          onClear={() => selectedId && void clearLogs(selectedId)}
          onOpenLink={(url) => void run(() => window.api.openExternal(url))}
        />
      </div>

      {dialog && (
        <ProcessDialog
          mode={dialog.mode}
          process={dialog.process}
          onClose={() => setDialog(null)}
          onSaved={(created) => void handleSaved(created)}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
