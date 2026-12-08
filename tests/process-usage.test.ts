import { describe, expect, it } from 'vitest'
import type { ProcessConfig } from '../shared/types'
import { parseUsage, ProcessManager, type Shell } from '../electron/process-manager'
import { formatMemory } from '../src/lib/format'

describe('formatMemory', () => {
  it('0 字节显示为 0 KB', () => {
    expect(formatMemory(0)).toBe('0 KB')
  })
  it('不足 1 MB 显示为 KB', () => {
    expect(formatMemory(512 * 1024)).toBe('512 KB')
  })
  it('MB 区间四舍五入为整数 MB', () => {
    expect(formatMemory(45 * 1024 * 1024)).toBe('45 MB')
  })
  it('达到 1024 MB 起显示为 GB（一位小数）', () => {
    expect(formatMemory(1.5 * 1024 * 1024 * 1024)).toBe('1.5 GB')
  })
})

describe('parseUsage', () => {
  it('解析 ps 输出并按 pgid 聚合（rss 单位 KB 转字节）', () => {
    const output = '  100   1.5   1024\n  100   0.5   2048\n  200   3.0  65536\n'
    const map = parseUsage(output)
    expect(map.get(100)).toEqual({ cpu: 2, rssBytes: 3 * 1024 * 1024 })
    expect(map.get(200)).toEqual({ cpu: 3, rssBytes: 64 * 1024 * 1024 })
  })
  it('跳过空行与非数字行，非法 cpu 按缺失处理', () => {
    const output = '\n  abc   1.0   1024\n  300   x   1024\n  301   2.0\n'
    const map = parseUsage(output)
    // 'abc' 非 pgid、'301' 缺 rss 列，均整行跳过；'300' 的 cpu 非数字按 0 处理
    expect(map.size).toBe(1)
    expect(map.get(300)).toEqual({ cpu: 0, rssBytes: 1024 * 1024 })
    expect(map.get(301)).toBeUndefined()
  })
  it('空输出返回空 Map', () => {
    expect(parseUsage('').size).toBe(0)
  })
})

const shell: Shell = { path: '/bin/sh', args: (command) => ['-c', command] }

function config(command: string): ProcessConfig {
  return {
    id: 'p1',
    name: 'test',
    cwd: process.cwd(),
    command,
    createdAt: Date.now(),
    order: 0
  }
}

async function waitFor(check: () => boolean, timeout = 10000): Promise<void> {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 30))
  }
  throw new Error('等待超时')
}

describe('进程组用量采样', () => {
  it('运行中的进程会在采样后带上 cpu 与 mem（字节）', async () => {
    const manager = new ProcessManager(shell, 200)
    manager.start(config('sleep 30'))
    try {
      await waitFor(() => (manager.getState('p1').mem ?? 0) > 0)
      const state = manager.getState('p1')
      expect(state.cpu).toBeDefined()
      expect(state.cpu).toBeGreaterThanOrEqual(0)
      expect(state.mem).toBeGreaterThan(0)
    } finally {
      await manager.dispose()
    }
  })

  it('进程停止后 state 不再携带 cpu/mem', async () => {
    const manager = new ProcessManager(shell, 200)
    manager.start(config('sleep 30'))
    try {
      // 先等采样真正写入 cpu/mem，再停止，确保验证的是“退出不残留用量”而非从未采样
      await waitFor(() => manager.getState('p1').mem !== undefined)
      await manager.stop('p1')
      await waitFor(() => manager.getState('p1').status === 'stopped')
      expect(manager.getState('p1').cpu).toBeUndefined()
      expect(manager.getState('p1').mem).toBeUndefined()
    } finally {
      await manager.dispose()
    }
  })
})
