import { describe, expect, it } from 'vitest'
import { moveProcess } from '../src/lib/process-order'

type MoveCase = {
  name: string
  source: string
  target: string
  position: 'before' | 'after'
  expected: string[]
}

const ids = ['A', 'B', 'C']

const cases: MoveCase[] = [
  { name: 'C 移到 A 之前', source: 'C', target: 'A', position: 'before', expected: ['C', 'A', 'B'] },
  { name: 'A 移到 C 之后', source: 'A', target: 'C', position: 'after', expected: ['B', 'C', 'A'] },
  { name: 'B 上移到 A 之前', source: 'B', target: 'A', position: 'before', expected: ['B', 'A', 'C'] },
  { name: 'B 下移到 C 之后', source: 'B', target: 'C', position: 'after', expected: ['A', 'C', 'B'] },
  { name: 'A 放到 B 之前保持不变', source: 'A', target: 'B', position: 'before', expected: ['A', 'B', 'C'] },
  { name: 'C 放到 B 之后保持不变', source: 'C', target: 'B', position: 'after', expected: ['A', 'B', 'C'] },
  { name: 'B 放到自己之前保持不变', source: 'B', target: 'B', position: 'before', expected: ['A', 'B', 'C'] },
  { name: 'B 放到自己之后保持不变', source: 'B', target: 'B', position: 'after', expected: ['A', 'B', 'C'] },
  { name: '缺失源 ID 保持不变', source: 'X', target: 'A', position: 'before', expected: ['A', 'B', 'C'] },
  { name: '缺失目标 ID 保持不变', source: 'A', target: 'X', position: 'after', expected: ['A', 'B', 'C'] }
]

describe('moveProcess', () => {
  it.each(cases)('$name', ({ source, target, position, expected }) => {
    expect(moveProcess(ids, source, target, position)).toEqual(expected)
  })

  it('空列表与单项列表保持原样', () => {
    expect(moveProcess([], 'A', 'B', 'before')).toEqual([])
    expect(moveProcess(['A'], 'A', 'A', 'before')).toEqual(['A'])
    expect(moveProcess(['A'], 'A', 'A', 'after')).toEqual(['A'])
  })

  it('不修改输入数组', () => {
    const input = ['A', 'B', 'C']
    expect(moveProcess(input, 'C', 'A', 'before')).toEqual(['C', 'A', 'B'])
    expect(input).toEqual(['A', 'B', 'C'])
  })
})
