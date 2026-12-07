import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerIpc } from '../electron/ipc'

const { handlers, openExternal } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  openExternal: vi.fn()
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler) },
  shell: { openExternal },
  dialog: {}
}))

beforeEach(() => {
  handlers.clear()
  openExternal.mockReset().mockResolvedValue(undefined)
  registerIpc({} as Parameters<typeof registerIpc>[0])
})

async function open(url: unknown): Promise<unknown> {
  const handler = handlers.get('shell:openExternal')
  expect(handler, '应注册外部链接打开通道').toBeDefined()
  return handler!(undefined, url)
}

describe('打开日志链接', () => {
  it('调用默认浏览器打开 HTTP 链接', async () => {
    expect(await open('http://localhost:3000/?a=1&b=2')).toEqual({ ok: true })
    expect(openExternal).toHaveBeenCalledWith('http://localhost:3000/?a=1&b=2')
  })

  it.each(['javascript:alert(1)', 'file:///tmp/a', 'ftp://example.com', 'http://', null, 123])('拒绝无效或不支持的地址 %s', async (url) => {
    expect(await open(url)).toMatchObject({ ok: false })
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('将浏览器打开失败返回给界面', async () => {
    openExternal.mockRejectedValueOnce(new Error('无法启动浏览器'))
    expect(await open('https://example.com')).toEqual({ ok: false, error: '打开链接失败：无法启动浏览器' })
  })
})
