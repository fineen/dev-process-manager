type Props = {
  onAdd: () => void
  onStartAll: () => void
  onStopAll: () => void
  onRestartAll: () => void
}

export function Toolbar({ onAdd, onStartAll, onStopAll, onRestartAll }: Props) {
  return (
    <header className="toolbar">
      <div className="toolbar-title">开发进程管理器</div>
      <div className="toolbar-actions">
        <button className="btn" onClick={onAdd}>
          + 添加进程
        </button>
        <button className="btn btn-start" onClick={onStartAll}>
          ▶ 全部启动
        </button>
        <button className="btn btn-stop" onClick={onStopAll}>
          ■ 全部停止
        </button>
        <button className="btn" onClick={onRestartAll}>
          ⟳ 全部重启
        </button>
      </div>
    </header>
  )
}
