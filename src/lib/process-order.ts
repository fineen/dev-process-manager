export type MovePosition = 'before' | 'after'

/**
 * 计算把 sourceId 移动到 targetId 之前或之后的新顺序。
 * 非法 ID 或原地投放时返回内容不变的新数组，不修改输入。
 */
export function moveProcess(
  ids: readonly string[],
  sourceId: string,
  targetId: string,
  position: MovePosition
): string[] {
  if (sourceId === targetId) return [...ids]
  if (!ids.includes(sourceId) || !ids.includes(targetId)) return [...ids]

  const remaining = ids.filter((id) => id !== sourceId)
  const targetIndex = remaining.indexOf(targetId)
  const insertIndex = position === 'before' ? targetIndex : targetIndex + 1
  const next = [...remaining.slice(0, insertIndex), sourceId, ...remaining.slice(insertIndex)]

  const changed = next.some((id, index) => id !== ids[index])
  return changed ? next : [...ids]
}
