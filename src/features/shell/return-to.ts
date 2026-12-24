/**
 * Post-auth return targets are untrusted URL input, so they are normalized to a
 * same-origin relative path from a fixed allowlist before the router ever sees
 * them. The raw value is never handed to window.location or router.history.
 */

/** Internal pages a login or signup may return to. `/jobs` also covers `/jobs/<slug>` and `/jobs/manage`. `/my-profile` and `/claim` are the claimed-consultant pages (signed-out consultants must land back on their profile after login). */
const ALLOWED_RETURN_PATHS = [
  "/",
  "/jobs",
  "/candidates",
  "/my-candidates",
  "/matches",
  "/submissions",
  "/interviews",
  "/activity",
  "/team",
  "/my-jobs",
  "/my-profile",
  "/claim",
] as const

const RETURN_TO_ORIGIN = "https://projects.invalid"
const RETURN_TO_MAX_LENGTH = 512

/** C0 controls and DEL: never valid in a URL the router should follow. */
function hasControlCharacters(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function isAllowedPath(pathname: string): boolean {
  return ALLOWED_RETURN_PATHS.some(
    (allowed) => pathname === allowed || (allowed !== "/" && pathname.startsWith(allowed + "/")),
  )
}

/**
 * Accept only a trimmed, same-origin relative URL of at most 512 characters on
 * an allowlisted path. Returns `pathname + search` (the hash is dropped) or
 * undefined when the value is not trustworthy.
 */
export function safeReturnTo(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > RETURN_TO_MAX_LENGTH) return undefined
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return undefined
  if (trimmed.includes("\\")) return undefined
  if (hasControlCharacters(trimmed)) return undefined

  let url: URL
  try {
    url = new URL(trimmed, RETURN_TO_ORIGIN)
  } catch {
    return undefined
  }
  if (url.origin !== RETURN_TO_ORIGIN) return undefined
  if (!isAllowedPath(url.pathname)) return undefined
  return url.pathname + url.search
}

/**
 * Post-signup landing: a pending auto-join user (complete company profile at
 * their domain, mailbox unverified) waits inside the app shell, whose gate
 * renders the verification screen; everyone else completes onboarding first.
 */
export function postSignupTarget(pending: boolean): "/dashboard" | "/onboarding" {
  return pending ? "/dashboard" : "/onboarding"
}

export type ReturnToSearch = { returnTo?: string }

/** validateSearch for the login and signup routes: keep only a safe target. */
export function returnToSearch(search: Record<string, unknown>): ReturnToSearch {
  const returnTo = safeReturnTo(search.returnTo)
  return returnTo ? { returnTo } : {}
}
