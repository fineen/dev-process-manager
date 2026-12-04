import type { RuntimeState } from '../../shared/types'

export function formatDuration(from: number, now: number): string {
  const total = Math.max(0, Math.floor((now - from) / 1000))
  if (total < 60) return `${total}s`
  const minutes = Math.floor(total / 60)
  if (minutes < 60) return `${minutes}m ${total % 60}s`
  const hours = Math.floor(minutes / 60)
  return `${hours}h ${minutes % 60}m`
}

export function statusLabel(state: RuntimeState): string {
  switch (state.status) {
    case 'running':
      return '运行中'
    case 'starting':
      return '启动中'
    case 'stopping':
      return '停止中'
    case 'crashed':
      return '异常退出'
    default:
      return '已停止'
  }
}

export function statusClass(state: RuntimeState): string {
  return `dot dot-${state.status}`
}
