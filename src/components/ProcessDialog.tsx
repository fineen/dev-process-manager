import { useEffect, useState } from 'react'
import type { ProcessConfig } from '../../shared/types'
import { validateEnvironment } from '../../shared/environment'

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
  const [envRows, setEnvRows] = useState(() =>
    Object.entries(process?.env ?? {}).map(([name, value]) => ({ name, value }))
  )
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
    const entries: [string, string][] = []
    const names = new Set<string>()
    for (const row of envRows) {
      if (!row.name.trim() && row.value === '') continue
      const key = row.name.trim()
      if (!key) return setError('请填写环境变量名')
      if (names.has(key)) return setError(`环境变量名重复：${key}`)
      names.add(key)
      entries.push([key, row.value])
    }
    const env = Object.fromEntries(entries)
    const envError = validateEnvironment(env)
    if (envError) return setError(envError)
    setSubmitting(true)
    setError(null)
    const input = { name, cwd, command, env }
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
        <div className="field">
          <label>环境变量</label>
          {envRows.map((row, index) => (
            <div className="env-row" key={index}>
              <input
                aria-label={`环境变量名 ${index + 1}`}
                placeholder="变量名，如 NODE_ENV"
                value={row.name}
                onChange={(event) => setEnvRows((rows) => rows.map((item, i) =>
                  i === index ? { ...item, name: event.target.value } : item
                ))}
              />
              <input
                aria-label={`环境变量值 ${index + 1}`}
                placeholder="值（可为空）"
                value={row.value}
                onChange={(event) => setEnvRows((rows) => rows.map((item, i) =>
                  i === index ? { ...item, value: event.target.value } : item
                ))}
              />
              <button className="btn btn-sm" aria-label={`删除环境变量 ${index + 1}`}
                onClick={() => setEnvRows((rows) => rows.filter((_, i) => i !== index))}>
                删除
              </button>
            </div>
          ))}
          <button className="btn btn-sm" onClick={() => setEnvRows((rows) => [...rows, { name: '', value: '' }])}>
            添加环境变量
          </button>
          <div className="hint">继承系统环境，同名变量由此处覆盖。保存后下次启动或重启生效。</div>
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
