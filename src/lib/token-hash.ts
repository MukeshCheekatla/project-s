import { createHash } from 'node:crypto'

/**
 * SHA-256 hex of a raw bearer or invite token. Tokens are stored only as
 * hashes, so this is the shared lookup key for every token table.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}
