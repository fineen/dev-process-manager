import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '..', 'build')
mkdirSync(buildDir, { recursive: true })

const crcTable = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  crcTable[n] = c >>> 0
}

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const typeBuf = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])))
  return Buffer.concat([length, typeBuf, data, crc])
}

function encodePng(width, height, pixels) {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    Buffer.from(pixels.buffer, pixels.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function blend(px, size, x, y, color, alpha) {
  if (alpha <= 0 || x < 0 || y < 0 || x >= size || y >= size) return
  const i = (y * size + x) * 4
  const dstA = px[i + 3] / 255
  const outA = alpha + dstA * (1 - alpha)
  if (outA <= 0) return
  for (let c = 0; c < 3; c++) {
    px[i + c] = (color[c] * alpha + px[i + c] * dstA * (1 - alpha)) / outA
  }
  px[i + 3] = outA * 255
}

function sdRoundRect(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - hw + r
  const dy = Math.abs(y - cy) - hh + r
  const ax = Math.max(dx, 0)
  const ay = Math.max(dy, 0)
  return Math.min(Math.max(dx, dy), 0) + Math.hypot(ax, ay) - r
}

function sdSegment(x, y, ax, ay, bx, by) {
  const pax = x - ax
  const pay = y - ay
  const bax = bx - ax
  const bay = by - ay
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay) / (bax * bax + bay * bay)))
  return Math.hypot(pax - bax * h, pay - bay * h)
}

// 按 1024 设计稿等比绘制；内容区 824，四周留白 100，符合 macOS 图标网格
const DESIGN = 1024
const BODY_SIZE = 824
const BODY_RADIUS = 185
const CONTENT_WIDTH = 452

function drawIcon(size) {
  const px = new Uint8ClampedArray(size * size * 4)
  const k = size / DESIGN
  const cx = size / 2
  const cy = size / 2
  const bodyHalf = (BODY_SIZE / 2) * k

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sdf = sdRoundRect(x + 0.5, y + 0.5, cx, cy, bodyHalf, bodyHalf, BODY_RADIUS * k)
      const coverage = Math.min(1, Math.max(0, 0.5 - sdf))
      if (coverage <= 0) continue
      const t = Math.min(1, Math.max(0, (y - (cy - bodyHalf)) / (bodyHalf * 2)))
      const color = [
        Math.round(48 + (13 - 48) * t),
        Math.round(63 + (22 - 63) * t),
        Math.round(92 + (40 - 92) * t)
      ]
      blend(px, size, x, y, color, coverage)
    }
  }

  // 进程列表：圆点表示状态（running / starting / stopped），右侧长条表示进程
  const rows = [
    { width: CONTENT_WIDTH, dot: [34, 197, 94], barAlpha: 0.92 },
    { width: 366, dot: [56, 189, 248], barAlpha: 0.48 },
    { width: 286, dot: [100, 116, 139], barAlpha: 0.38 }
  ]
  const rowH = 92 * k
  const gap = 84 * k
  const x0 = cx - ((CONTENT_WIDTH / 2) * k)
  const totalH = rows.length * rowH + (rows.length - 1) * gap
  let rowY = cy - totalH / 2

  for (const row of rows) {
    const midY = rowY + rowH / 2
    const dotR = 26 * k
    const dotX = x0 + dotR
    const barX = x0 + dotR * 2 + 36 * k
    const barH = 46 * k
    const barW = row.width * k - (barX - x0)

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const sdf = sdRoundRect(x + 0.5, y + 0.5, barX + barW / 2, midY, barW / 2, barH / 2, barH / 2)
        const coverage = Math.min(1, Math.max(0, 0.5 - sdf))
        blend(px, size, x, y, row.dot, coverage * row.barAlpha)
      }
    }

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x + 0.5 - dotX, y + 0.5 - midY)
        const coverage = Math.min(1, Math.max(0, dotR - d + 0.5))
        blend(px, size, x, y, row.dot, coverage)
      }
    }

    rowY += rowH + gap
  }

  return encodePng(size, size, px)
}

function drawTray(size) {
  const px = new Uint8ClampedArray(size * size * 4)
  const thickness = size * 0.11
  const ax = size * 0.24
  const ay = size * 0.26
  const mx = size * 0.52
  const my = size * 0.5
  const bx = size * 0.24
  const by = size * 0.74

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px0 = x + 0.5
      const py0 = y + 0.5
      const d = Math.min(sdSegment(px0, py0, ax, ay, mx, my), sdSegment(px0, py0, mx, my, bx, by))
      const coverage = Math.min(1, Math.max(0, thickness / 2 - d + 0.5))
      blend(px, size, x, y, [0, 0, 0], coverage)
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sdf = sdRoundRect(x + 0.5, y + 0.5, size * 0.66, size * 0.72, size * 0.17, size * 0.05, size * 0.02)
      const coverage = Math.min(1, Math.max(0, 0.5 - sdf))
      blend(px, size, x, y, [0, 0, 0], coverage)
    }
  }

  return encodePng(size, size, px)
}

writeFileSync(join(buildDir, 'icon.png'), drawIcon(1024))
writeFileSync(join(buildDir, 'trayTemplate.png'), drawTray(32))
writeFileSync(join(buildDir, 'trayTemplate@2x.png'), drawTray(64))
console.log('icons written to', buildDir)
