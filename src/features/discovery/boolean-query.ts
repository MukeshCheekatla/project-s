/**
 * Boolean search language used by both job and consultant discovery.
 * Supports AND, OR, NOT, parentheses, quoted phrases and trailing wildcards.
 * Adjacent terms imply AND: 'spring NOT kafka' == 'spring AND NOT kafka'.
 */

export type BooleanQueryNode =
  | { type: 'term'; value: string; wildcard: boolean; phrase: boolean }
  | { type: 'and' | 'or'; left: BooleanQueryNode; right: BooleanQueryNode }
  | { type: 'not'; node: BooleanQueryNode }

export class BooleanQueryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BooleanQueryError'
  }
}

type Token =
  | { type: 'and' | 'or' | 'not' | 'lparen' | 'rparen' }
  | { type: 'term'; value: string; wildcard: boolean; phrase: boolean }

const OPERATORS: Record<string, 'and' | 'or' | 'not'> = {
  AND: 'and',
  OR: 'or',
  NOT: 'not',
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < input.length) {
    const char = input[i]
    if (char === ' ' || char === '\t' || char === '\n') {
      i++
      continue
    }
    if (char === '(') {
      tokens.push({ type: 'lparen' })
      i++
      continue
    }
    if (char === ')') {
      tokens.push({ type: 'rparen' })
      i++
      continue
    }
    if (char === '"') {
      const end = input.indexOf('"', i + 1)
      if (end === -1) throw new BooleanQueryError('Unclosed quoted phrase')
      const value = input.slice(i + 1, end).trim()
      if (value) tokens.push({ type: 'term', value, wildcard: false, phrase: true })
      i = end + 1
      continue
    }
    let raw = ''
    while (i < input.length && !' \t\n()"'.includes(input[i])) {
      raw += input[i]
      i++
    }
    const wildcard = raw.endsWith('*')
    const value = raw.replace(/\*+$/, '').trim()
    if (!value) continue
    const op = OPERATORS[value.toUpperCase()]
    if (op && !wildcard) tokens.push({ type: op })
    else tokens.push({ type: 'term', value, wildcard, phrase: false })
  }
  return tokens
}

/** Parse a query string into an AST. Empty input means no filter (returns null). */
export function parseBooleanQuery(input: string | null | undefined): BooleanQueryNode | null {
  const tokens = tokenize((input ?? '').trim())
  if (tokens.length === 0) return null

  let position = 0
  const peek = () => tokens[position]
  const next = () => tokens[position++]

  function parsePrimary(): BooleanQueryNode {
    const token = next()
    if (!token) throw new BooleanQueryError('Unexpected end of query')
    if (token.type === 'lparen') {
      const inner = parseOr()
      const closing = next()
      if (!closing || closing.type !== 'rparen') {
        throw new BooleanQueryError('Missing closing parenthesis')
      }
      return inner
    }
    if (token.type === 'term') return token
    throw new BooleanQueryError('Unexpected operator in query')
  }

  function parseNot(): BooleanQueryNode {
    if (peek()?.type === 'not') {
      next()
      return { type: 'not', node: parseNot() }
    }
    return parsePrimary()
  }

  function parseAnd(): BooleanQueryNode {
    let left = parseNot()
    for (;;) {
      const token = peek()
      if (!token) break
      if (token.type === 'and') {
        next()
        left = { type: 'and', left, right: parseNot() }
        continue
      }
      if (token.type === 'term' || token.type === 'lparen' || token.type === 'not') {
        left = { type: 'and', left, right: parseNot() }
        continue
      }
      break
    }
    return left
  }

  function parseOr(): BooleanQueryNode {
    let left = parseAnd()
    while (peek()?.type === 'or') {
      next()
      left = { type: 'or', left, right: parseAnd() }
    }
    return left
  }

  const ast = parseOr()
  if (position !== tokens.length) throw new BooleanQueryError('Unexpected token in query')
  return ast
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter(Boolean)
}

function termMatches(node: Extract<BooleanQueryNode, { type: 'term' }>, haystack: string): boolean {
  const needle = node.value.toLowerCase()
  if (node.phrase) return haystack.toLowerCase().includes(needle)
  if (node.wildcard) return words(haystack).some((word) => word.startsWith(needle))
  return haystack.toLowerCase().includes(needle)
}

/** Evaluate a parsed query against one text value or a list of searchable fields. */
export function evaluateBooleanQuery(
  node: BooleanQueryNode | null,
  haystack: string | readonly string[],
): boolean {
  if (!node) return true
  const text = typeof haystack === 'string' ? haystack : haystack.join(' ')
  switch (node.type) {
    case 'term':
      return termMatches(node, text)
    case 'not':
      return !evaluateBooleanQuery(node.node, text)
    case 'and':
      return evaluateBooleanQuery(node.left, text) && evaluateBooleanQuery(node.right, text)
    case 'or':
      return evaluateBooleanQuery(node.left, text) || evaluateBooleanQuery(node.right, text)
  }
}

/** Convenience: parse and evaluate in one step. Throws BooleanQueryError on bad syntax. */
export function matchesBooleanQuery(
  query: string | null | undefined,
  haystack: string | readonly string[],
): boolean {
  return evaluateBooleanQuery(parseBooleanQuery(query), haystack)
}
