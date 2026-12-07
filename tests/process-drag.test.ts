import { describe, expect, it } from 'vitest'
import { getDragPlacement, type DragTarget } from '../src/lib/process-drag'

const ids = ['A', 'B', 'C']

type PlacementCase = {
  name: string
  source: string
  target: DragTarget
  placeholderIndex: number
  inSourceSlot: boolean
  orderedIds: string[]
}

const cases: PlacementCase[] = [
  {
    name: 'C 拖到 A 之前',
    source: 'C',
    target: { id: 'A', position: 'before' },
    placeholderIndex: 0,
    inSourceSlot: false,
    orderedIds: ['C', 'A', 'B']
  },
  {
    name: 'A 拖到 C 之后',
    source: 'A',
    target: { id: 'C', position: 'after' },
    placeholderIndex: 3,
    inSourceSlot: false,
    orderedIds: ['B', 'C', 'A']
  },
  {
    name: 'B 拖到 A 之后为原地目标',
    source: 'B',
    target: { id: 'A', position: 'after' },
    placeholderIndex: 1,
    inSourceSlot: true,
    orderedIds: ['A', 'B', 'C']
  },
  {
    name: 'A 拖到 B 之后',
    source: 'A',
    target: { id: 'B', position: 'after' },
    placeholderIndex: 2,
    inSourceSlot: false,
    orderedIds: ['B', 'A', 'C']
  },
  {
    name: 'B 拖到 C 之前为原地目标',
    source: 'B',
    target: { id: 'C', position: 'before' },
    placeholderIndex: 1,
    inSourceSlot: true,
    orderedIds: ['A', 'B', 'C']
  },
  {
    name: 'C 拖到 B 之前',
    source: 'C',
    target: { id: 'B', position: 'before' },
    placeholderIndex: 1,
    inSourceSlot: false,
    orderedIds: ['A', 'C', 'B']
  },
  {
    name: 'B 拖到自身之前为原地目标',
    source: 'B',
    target: { id: 'B', position: 'before' },
    placeholderIndex: 1,
    inSourceSlot: true,
    orderedIds: ['A', 'B', 'C']
  },
  {
    name: 'B 拖到自身之后为原地目标',
    source: 'B',
    target: { id: 'B', position: 'after' },
    placeholderIndex: 1,
    inSourceSlot: true,
    orderedIds: ['A', 'B', 'C']
  }
]

describe('getDragPlacement', () => {
  it.each(cases)('$name', ({ source, target, placeholderIndex, inSourceSlot, orderedIds }) => {
    expect(getDragPlacement(ids, source, target)).toEqual({
      placeholderIndex,
      inSourceSlot,
      orderedIds
    })
  })

  it('无目标时返回 null', () => {
    expect(getDragPlacement(ids, 'A', null)).toBeNull()
  })

  it('源不存在时返回 null', () => {
    expect(getDragPlacement(ids, 'X', { id: 'A', position: 'before' })).toBeNull()
  })

  it('目标不存在时返回 null', () => {
    expect(getDragPlacement(ids, 'A', { id: 'X', position: 'after' })).toBeNull()
  })

  it('空列表返回 null', () => {
    expect(getDragPlacement([], 'A', { id: 'A', position: 'before' })).toBeNull()
  })

  it('单项列表拖到自身返回源槽位', () => {
    expect(getDragPlacement(['A'], 'A', { id: 'A', position: 'after' })).toEqual({
      placeholderIndex: 0,
      inSourceSlot: true,
      orderedIds: ['A']
    })
  })

  it('不修改输入，返回独立的顺序数组', () => {
    const input = Object.freeze(['A', 'B', 'C'])
    const placement = getDragPlacement(input, 'C', { id: 'A', position: 'before' })

    expect(input).toEqual(['A', 'B', 'C'])
    expect(placement?.orderedIds).toEqual(['C', 'A', 'B'])
    expect(placement?.orderedIds).not.toBe(input)
  })
})
