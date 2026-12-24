export type OperatorRole = 'owner'

export function isOperatorEmail(email: string): boolean {
  const allowlist = process.env.PLATFORM_ADMIN_EMAILS ?? process.env.OWNER_CONSOLE_EMAILS ?? ''
  if (!allowlist.trim()) return false
  const normalized = email.trim().toLowerCase()
  return allowlist
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(normalized)
}