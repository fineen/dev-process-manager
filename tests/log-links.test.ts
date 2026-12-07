import { describe, expect, it } from 'vitest'
import { ansiToHtml } from '../src/lib/ansi'

describe('日志链接', () => {
  it('将本地及远程 HTTP 地址转换为链接，并保留查询参数', () => {
    const html = ansiToHtml('访问 http://localhost:5173/ 和 https://example.com/?a=1&b=2')
    expect(html).toContain('<a href="http://localhost:5173/">http://localhost:5173/</a>')
    expect(html).toContain('<a href="https://example.com/?a=1&amp;b=2">')
  })

  it('保留 ANSI 颜色和 HTML 转义，不把包围标点放进链接', () => {
    const html = ansiToHtml('\x1b[32m(http://127.0.0.1:3000/path).\x1b[0m <script>')
    expect(html).toContain('color:rgb(')
    expect(html).toContain('<a href="http://127.0.0.1:3000/path">http://127.0.0.1:3000/path</a>).')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>')
  })

  it('保留 URL 内部成对括号', () => {
    expect(ansiToHtml('https://example.com/a_(b)')).toContain('href="https://example.com/a_(b)"')
  })

  it('不重复嵌套已有 OSC 超链接', () => {
    const html = ansiToHtml('\x1b]8;;https://example.com\x07https://example.com\x1b]8;;\x07')
    expect(html.match(/<a /g)).toHaveLength(1)
  })

  it('不为其他协议和无效 HTTP 地址创建链接', () => {
    expect(ansiToHtml('javascript:alert(1) file:///tmp/a http://')).not.toContain('<a ')
  })
})

// URL 内部的高亮不能破坏链接地址。
describe('搜索模式日志链接', () => {
  it('高亮链接文字时保留完整的跳转地址', async () => {
    const { searchToHtml } = await import('../src/lib/ansi')
    expect(searchToHtml('访问 http://localhost:3000/?a=1&b=2', 'LOCALHOST')).toContain(
      '<a href="http://localhost:3000/?a=1&amp;b=2">http://<mark>localhost</mark>:3000/?a=1&amp;b=2</a>'
    )
  })
})

describe('URL 中途切换 ANSI 样式', () => {
  it('端口加粗时链接仍指向完整地址', () => {
    const html = ansiToHtml('\x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[0m')
    const addresses = [...html.matchAll(/<a href="([^"]+)">/g)].map((match) => match[1])
    expect(addresses.length).toBeGreaterThan(0)
    expect(addresses.every((url) => url === 'http://localhost:5173/')).toBe(true)
    expect(html).toContain('font-weight:bold')
  })
})

describe('跨链接边界搜索', () => {
  it('同时高亮普通文字和链接中的命中部分', async () => {
    const { searchToHtml } = await import('../src/lib/ansi')
    const html = searchToHtml('访问 http://localhost:3000 已启动', '访问 http')
    expect(html).toContain('<mark>访问 </mark><a href="http://localhost:3000"><mark>http</mark>')
  })
})
