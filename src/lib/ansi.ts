import { AnsiUp } from 'ansi_up'

const ansi = new AnsiUp()
ansi.use_classes = false
ansi.escape_html = true

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char: string) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;'
  })[char]!)
}

function decodeHtml(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#x27);/g, (entity: string) => ({
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'"
  })[entity]!)
}

// 在完整可见文本上识别 URL，再映射回各段 ANSI 样式，避免端口加粗截断地址。
function linkifyHtml(html: string): string {
  let inLink = false
  let offset = 0
  const parts = html.split(/(<[^>]*>)/g).map((html: string) => {
    if (html.startsWith('<')) {
      if (html.startsWith('<a ')) inLink = true
      if (html === '</a>') inLink = false
      return { html, text: '', offset, inLink }
    }
    const text = decodeHtml(html)
    const part = { html, text, offset, inLink }
    offset += text.length
    return part
  })
  // 已有 OSC 链接用占位符隔开，防止重复识别及跨链接拼接。
  const text = parts.map((part) => part.inLink ? '\0'.repeat(part.text.length) : part.text).join('')
  const ranges: { start: number; end: number; url: string }[] = []
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'\x00-\x1f]+/gi)) {
    let url = match[0].replace(/[.,;:!?，。；：！？、]+$/u, '')
    // 句子外层括号不属于 URL，路径中的成对括号则保留。
    while (/[)\]}]$/.test(url)) {
      const closing = url.at(-1)!
      const opening = ({ ')': '(', ']': '[', '}': '{' })[closing]!
      if (url.split(closing).length <= url.split(opening).length) break
      url = url.slice(0, -1).replace(/[.,;:!?，。；：！？、]+$/u, '')
    }
    try {
      new URL(url)
    } catch {
      continue
    }
    ranges.push({ start: match.index!, end: match.index! + url.length, url })
  }
  let rangeIndex = 0
  return parts.map((part) => {
    if (!part.text || part.inLink) return part.html
    let cursor = 0
    let result = ''
    while (rangeIndex < ranges.length) {
      const range = ranges[rangeIndex]
      if (range.end <= part.offset) {
        rangeIndex += 1
        continue
      }
      if (range.start >= part.offset + part.text.length) break
      const start = Math.max(0, range.start - part.offset)
      const end = Math.min(part.text.length, range.end - part.offset)
      result += escapeHtml(part.text.slice(cursor, start))
      result += `<a href="${escapeHtml(range.url)}">${escapeHtml(part.text.slice(start, end))}</a>`
      cursor = end
      if (range.end > part.offset + part.text.length) break
      rangeIndex += 1
    }
    return result + escapeHtml(part.text.slice(cursor))
  }).join('')
}

export function ansiToHtml(text: string): string {
  if (!text) return '&nbsp;'
  return linkifyHtml(ansi.ansi_to_html(text))
}

export function searchToHtml(text: string, query: string): string {
  const html = linkifyHtml(escapeHtml(text))
  if (!query) return html || '&nbsp;'
  const lower = text.toLowerCase()
  const needle = query.toLowerCase()
  let index = lower.indexOf(needle)
  let offset = 0
  return html.split(/(<[^>]*>)/g).map((part: string) => {
    if (part.startsWith('<')) return part
    const plain = decodeHtml(part)
    let cursor = 0
    let result = ''
    while (index !== -1 && index < offset + plain.length) {
      const start = Math.max(0, index - offset)
      const end = Math.min(plain.length, index + needle.length - offset)
      result += escapeHtml(plain.slice(cursor, start))
      result += `<mark>${escapeHtml(plain.slice(start, end))}</mark>`
      cursor = end
      if (index + needle.length > offset + plain.length) break
      index = lower.indexOf(needle, index + needle.length)
    }
    offset += plain.length
    return result + escapeHtml(plain.slice(cursor))
  }).join('') || '&nbsp;'
}
