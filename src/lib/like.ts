/** Escape ILIKE metacharacters so user input cannot widen the pattern. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&')
}
