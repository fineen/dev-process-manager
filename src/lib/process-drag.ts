import { moveProcess, type MovePosition } from './process-order'

export type DragTarget = { id: string; position: MovePosition }

export type DragPlacement = {
  placeholderIndex: number
  inSourceSlot: boolean
  orderedIds: string[]
}

/**
 * 计算拖动占位位置与最终顺序。
 * placeholderIndex 为在原始列表中插入占位框的边界索引，等于列表长度时表示末尾。
 * 无目标或源/目标不存在时返回 null；目标等价于原顺序时归入源槽位。
 */
export function getDragPlacement(
  ids: readonly string[],
  sourceId: string,
  target: DragTarget | null
): DragPlacement | null {
  if (!target) return null
  if (!ids.includes(sourceId) || !ids.includes(target.id)) return null

  const orderedIds = moveProcess(ids, sourceId, target.id, target.position)
  const changed = orderedIds.some((id, index) => id !== ids[index])
  if (!changed) {
    return {
      placeholderIndex: ids.indexOf(sourceId),
      inSourceSlot: true,
      orderedIds
    }
  }

  const targetIndex = ids.indexOf(target.id)
  return {
    placeholderIndex: target.position === 'after' ? targetIndex + 1 : targetIndex,
    inSourceSlot: false,
    orderedIds
  }
}
