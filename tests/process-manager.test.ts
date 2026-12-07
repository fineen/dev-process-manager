import { existsSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import type { ProcessConfig } from '../shared/types'
import { parsePorts, ProcessManager, type Shell } from '../electron/process-manager'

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

describe('ProcessManager', () => {
  it('传递多个环境变量、覆盖继承值并保留空值和特殊字符', async () => {
    const manager = new ProcessManager(shell)
    vi.stubEnv('DPM_TEST_VALUE', 'original')
    vi.stubEnv('DPM_TEST_INHERITED', 'inherited')
    try {
      const env = { DPM_TEST_VALUE: ' a=b $HOME "中文" ', DPM_TEST_EMPTY: '', NO_COLOR: '1' }
      vi.stubEnv('FORCE_COLOR', undefined)
      manager.start({
        ...config(`node -e 'console.log(JSON.stringify([process.env.DPM_TEST_VALUE,process.env.DPM_TEST_EMPTY,process.env.DPM_TEST_INHERITED,process.env.NO_COLOR,process.env.FORCE_COLOR]))'`),
        env
      })
      await waitFor(() => manager.getState('p1').status === 'stopped')
      expect(manager.getLogs('p1')).toEqual([JSON.stringify([env.DPM_TEST_VALUE, '', 'inherited', '1', null])])
      expect(process.env.DPM_TEST_VALUE).toBe('original')
    } finally {
      vi.unstubAllEnvs()
      await manager.dispose()
    }
  })

  it('尊重 NO_COLOR，避免强制彩色导致子进程输出警告', async () => {
    const manager = new ProcessManager(shell)
    vi.stubEnv('NO_COLOR', '1')
    vi.stubEnv('FORCE_COLOR', undefined)
    try {
      manager.start(config(`node -e "console.log('NO_COLOR='+process.env.NO_COLOR);console.log('FORCE_COLOR='+process.env.FORCE_COLOR)"`))
      await waitFor(() => manager.getState('p1').status === 'stopped')
      expect(manager.getLogs('p1')).toEqual(['NO_COLOR=1', 'FORCE_COLOR=undefined'])
    } finally {
      vi.unstubAllEnvs()
      await manager.dispose()
    }
  })

  it('启动后进入 running 并捕获日志，停止后回到 stopped', async () => {
    const manager = new ProcessManager(shell)
    const result = manager.start(config(`node -e "console.log('hello'); setInterval(() => {}, 1000)"`))
    expect(result.ok).toBe(true)

    await waitFor(() => manager.getState('p1').status === 'running')
    await waitFor(() => manager.getLogs('p1').includes('hello'))
    expect(manager.runningIds()).toEqual(['p1'])

    await manager.stop('p1')
    expect(manager.getState('p1').status).toBe('stopped')
    expect(manager.runningIds()).toEqual([])
    await manager.dispose()
  })

  it('非零退出码标记为 crashed', async () => {
    const manager = new ProcessManager(shell)
    manager.start(config('node -e "process.exit(3)"'))
    await waitFor(() => manager.getState('p1').status === 'crashed')
    expect(manager.getState('p1').exitCode).toBe(3)
    await manager.dispose()
  })

  it('目录不存在时启动失败并给出错误', () => {
    const manager = new ProcessManager(shell)
    const result = manager.start({ ...config('echo hi'), cwd: '/definitely/not/exists' })
    expect(result.ok).toBe(false)
    expect(manager.getState('p1').status).toBe('crashed')
    expect(manager.getState('p1').error).toContain('工作目录不存在')
  })

  it('日志环形缓冲上限 5000 行', async () => {
    const manager = new ProcessManager(shell)
    manager.start(config(`node -e "for (let i = 0; i < 5100; i++) console.log(i)"`))
    await waitFor(() => manager.getState('p1').status === 'stopped')
    const lines = manager.getLogs('p1')
    expect(lines).toHaveLength(5000)
    expect(lines[lines.length - 1]).toContain('5099')
    await manager.dispose()
  })

  it('重新启动时清空上一轮日志', async () => {
    const manager = new ProcessManager(shell)
    const resets: string[] = []
    manager.on('logs', (payload: { id: string; reset?: boolean }) => {
      if (payload.reset) resets.push(payload.id)
    })

    manager.start(config(`node -e "console.log('first'); setInterval(() => {}, 1000)"`))
    await waitFor(() => manager.getLogs('p1').includes('first'))
    await manager.stop('p1')
    expect(manager.getLogs('p1')).toContain('first')

    manager.start(config(`node -e "console.log('second'); setInterval(() => {}, 1000)"`))
    expect(manager.getLogs('p1')).toEqual([])
    expect(resets).toContain('p1')

    await waitFor(() => manager.getLogs('p1').includes('second'))
    expect(manager.getLogs('p1')).not.toContain('first')
    await manager.stop('p1')
    await manager.dispose()
  })

  it('回车符覆盖同一行，不产生重复行', async () => {
    const manager = new ProcessManager(shell)
    manager.start(config(`node -e "process.stdout.write('a\\rb\\n')"`))
    await waitFor(() => manager.getState('p1').status === 'stopped')
    const lines = manager.getLogs('p1')
    expect(lines).toContain('b')
    expect(lines).not.toContain('a')
    await manager.dispose()
  })

  it('解析 lsof 输出中的监听端口', () => {
    const output = ['p123', 'cnode', 'f11', 'n*:3000', 'f12', 'n127.0.0.1:3000', 'f13', 'n[::1]:5173', 'f14', 'n*:http'].join('\n')
    expect(parsePorts(output)).toEqual([3000, 5173])
  })

  it.skipIf(!existsSync('/usr/sbin/lsof'))('识别运行中进程监听的端口', async () => {
    const manager = new ProcessManager(shell)
    manager.start(
      config(
        `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(0,'127.0.0.1',function(){console.log('PORT='+this.address().port)});setInterval(()=>{},1000)"`
      )
    )
    await waitFor(() => manager.getLogs('p1').some((line) => line.startsWith('PORT=')))
    const port = Number(manager.getLogs('p1').find((line) => line.startsWith('PORT='))!.slice(5))
    await waitFor(() => (manager.getState('p1').ports ?? []).includes(port), 15000)
    await manager.stop('p1')
    expect(manager.getState('p1').status).toBe('stopped')
    await manager.dispose()
  })
})
