import { useEffect, useState } from 'react'
import type { ProcessConfig } from '../../shared/types'

type Props = {
  mode: 'create' | 'edit'
  process?: ProcessConfig
  onClose: () => void
  onSaved: (created: boolean) => void
}

export function ProcessDialog({ mode, process, onClose, onSaved }: Props) {
  const [name, setName] = useState(process?.name ?? '')
  const [cwd, setCwd] = useState(process?.cwd ?? '')
  const [command, setCommand] = useState(process?.command ?? '')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const pickDirectory = async (): Promise<void> => {
    const selected = await window.api.selectDirectory()
    if (selected) setCwd(selected)
  }

  const submit = async (): Promise<void> => {
    if (!name.trim()) return setError('请填写进程名称')
    if (!cwd.trim()) return setError('请选择工作目录')
    if (!command.trim()) return setError('请填写启动命令')
    setSubmitting(true)
    setError(null)
    const input = { name, cwd, command }
    const result =
      mode === 'create' ? await window.api.create(input) : await window.api.update(process!.id, input)
    setSubmitting(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    onSaved(mode === 'create')
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal">
        <h2>{mode === 'create' ? '添加进程' : '编辑进程'}</h2>
        <div className="field">
          <label>进程名称</label>
          <input
            autoFocus
            value={name}
            placeholder="例如：SMT 后端"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="field">
          <label>工作目录</label>
          <div className="cwd-row">
            <input
              value={cwd}
              placeholder="/Users/you/project/server"
              onChange={(event) => setCwd(event.target.value)}
            />
            <button className="btn btn-sm" onClick={pickDirectory}>
              选择…
            </button>
          </div>
        </div>
        <div className="field">
          <label>启动命令</label>
          <input
            value={command}
            placeholder="例如：npm run dev"
            onChange={(event) => setCommand(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && void submit()}
          />
          <div className="hint">命令通过登录 shell 执行，可以使用 nvm、pnpm 等环境。</div>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary" onClick={() => void submit()} disabled={submitting}>
            {submitting ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
