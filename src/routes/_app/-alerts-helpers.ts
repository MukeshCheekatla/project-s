/** First free alert name for a duplicate: base, then "<base> copy", "<base> copy 2", ... */
export function nextDuplicateName(existingNames: Iterable<string>, base: string): string {
  const baseName = base.trim()
  const taken = new Set<string>()
  for (const name of existingNames) taken.add(name.trim())
  if (!taken.has(baseName)) return baseName
  const copyName = baseName + ' copy'
  if (!taken.has(copyName)) return copyName
  let suffix = 2
  while (taken.has(copyName + ' ' + suffix)) suffix += 1
  return copyName + ' ' + suffix
}

export type AlertSortKey = 'newest' | 'mostMatches' | 'name'

export type SortableAlert = {
  name: string
  matchCount: number
  createdAt: Date | string
}

function newestFirst(a: SortableAlert, b: SortableAlert): number {
  return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
}

/**
 * Order alerts for display without mutating the input. 'newest' preserves
 * the given (server) order; 'mostMatches' sorts by matchCount descending
 * with newest first on ties; 'name' sorts A-Z. Array.prototype.sort is
 * stable, so any remaining ties keep input order.
 */
export function sortAlerts<T extends SortableAlert>(
  alerts: readonly T[],
  sortKey: AlertSortKey,
): T[] {
  const sorted = [...alerts]
  if (sortKey === 'mostMatches') {
    sorted.sort((a, b) => b.matchCount - a.matchCount || newestFirst(a, b))
  } else if (sortKey === 'name') {
    sorted.sort((a, b) => a.name.localeCompare(b.name))
  }
  return sorted
}
