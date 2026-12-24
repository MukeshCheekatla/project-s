import { and, ilike, lt, or, sql, type AnyColumn, type SQL, type SQLWrapper } from 'drizzle-orm'

import { escapeLike } from '../../lib/like'

import type { BooleanQueryNode } from './boolean-query'
import { normalizeTokens } from './matching'
import { canonicalState } from './values'

export type PageCursor = { createdAt: Date; id: string }

/** Opaque, URL-safe cursor for keyset pagination. */
export function encodeCursor(cursor: PageCursor): string {
  const json = JSON.stringify({ t: cursor.createdAt.toISOString(), i: cursor.id })
  return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodeCursor(value: string | null | undefined): PageCursor | null {
  if (!value) return null
  try {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
    const parsed = JSON.parse(atob(padded)) as { t?: unknown; i?: unknown }
    if (typeof parsed.t !== 'string' || typeof parsed.i !== 'string') return null
    const createdAt = new Date(parsed.t)
    if (Number.isNaN(createdAt.getTime()) || parsed.i.length === 0) return null
    return { createdAt, id: parsed.i }
  } catch {
    return null
  }
}

export { escapeLike }

/** Distinct normalized tokens across required skills (mirrors matching.skillSet). */
export function requiredSkillTokens(skills: readonly string[]): string[] {
  return [...new Set(skills.flatMap((skill) => normalizeTokens(skill)))]
}

/**
 * SQL recall score: how many required skill tokens appear in a row's skills
 * jsonb. Used only to order a recall pool; exact scoring stays in JS
 * (matching.ts), so token-boundary approximations here cannot change scores.
 */
export function skillTokenOverlap(column: AnyColumn, tokens: readonly string[]): SQL<number> {
  if (tokens.length === 0) return sql`0`
  return sql`(select count(*)::int from jsonb_array_elements_text(${JSON.stringify(tokens)}::jsonb) as req(token) where exists (select 1 from jsonb_array_elements_text(${column}) as s(skill) where regexp_split_to_array(lower(s.skill), '[^a-z0-9+#.]+') @> array[req.token]))`
}

/** Count of title tokens present (case-insensitive substring) in a text column. Recall ordering only. */
export function tokenContainsCount(column: AnyColumn, tokens: readonly string[]): SQL<number> {
  let acc: SQL<number> = sql`0`
  for (const token of tokens.slice(0, 10)) {
    const pattern = '%' + escapeLike(token) + '%'
    acc = sql`${acc} + (case when ${column} ilike ${pattern} then 1 else 0 end)`
  }
  return acc
}

/**
 * Compile a parsed boolean query into one SQL predicate over a searchable text
 * expression. Filtering stays in the database, so pagination and indexes work.
 */
export function compileBooleanPredicate(
  node: BooleanQueryNode | null,
  text: SQL,
): SQL | undefined {
  if (!node) return undefined

  function term(value: string, wildcard: boolean): SQL {
    if (wildcard) {
      const pattern = '(^|[^a-z0-9+#.])' + value.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return sql`${text} ~* ${pattern}`
    }
    const pattern = '%' + escapeLike(value.toLowerCase()) + '%'
    return sql`${text} ILIKE ${pattern}`
  }

  function compile(current: import('./boolean-query').BooleanQueryNode): SQL {
    switch (current.type) {
      case 'term':
        return term(current.value, current.wildcard)
      case 'not':
        return sql`NOT (${compile(current.node)})`
      case 'and':
        return sql`(${compile(current.left)} AND ${compile(current.right)})`
      case 'or':
        return sql`(${compile(current.left)} OR ${compile(current.right)})`
    }
  }

  return compile(node)
}

/** Match a state code or full name against a location column. */
export function stateCondition(column: SQL | AnyColumn, state: string): SQL | undefined {
  const trimmed = state.trim()
  if (!trimmed) return undefined
  const code = trimmed.toUpperCase()
  const name = canonicalState(trimmed)
  const parts = [ilike(column, '%' + escapeLike(code) + '%')]
  if (name && name !== trimmed.toLowerCase()) {
    parts.push(ilike(column, '%' + escapeLike(name) + '%'))
  }
  return or(...parts)
}

/** Keyset condition for descending (createdAt, id) order. */
export function keysetCondition(
  createdAtColumn: SQLWrapper,
  idColumn: SQLWrapper,
  cursor: PageCursor | null,
): SQL | undefined {
  if (!cursor) return undefined
  // Postgres timestamps carry microseconds while a JS Date cursor carries
  // milliseconds. Treat the same millisecond as one bucket and break ties by id.
  const sameBucketEnd = new Date(cursor.createdAt.getTime() + 1)
  return or(
    lt(createdAtColumn, cursor.createdAt),
    and(lt(createdAtColumn, sameBucketEnd), lt(idColumn, cursor.id)),
  )
}
