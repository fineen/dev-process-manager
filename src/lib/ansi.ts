import { AnsiUp } from 'ansi_up'

const ansi = new AnsiUp()
ansi.use_classes = false
ansi.escape_html = true

export function ansiToHtml(text: string): string {
  if (!text) return '&nbsp;'
  return ansi.ansi_to_html(text)
}
