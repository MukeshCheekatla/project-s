/**
 * Absolute base URL of this app, used for links we put in email (invite
 * acceptance). `APP_URL` wins; `BETTER_AUTH_URL` is the existing deployment
 * value and the fallback, so a configured auth origin is enough.
 */
export function appBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.APP_URL || env.BETTER_AUTH_URL || 'http://localhost:3000'
  return raw.replace(/\/+$/, '')
}

/** The public accept link for an invitation token. */
export function inviteAcceptUrl(token: string, env: NodeJS.ProcessEnv = process.env): string {
  return `${appBaseUrl(env)}/invite/${encodeURIComponent(token)}`
}
