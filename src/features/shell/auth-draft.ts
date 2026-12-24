/** Signup/login draft kept in sessionStorage so typed details survive a switch to the other form. */
export type AuthDraft = {
  firstName?: string
  lastName?: string
  title?: string
  workRole?: string
  email?: string
}

const KEY = "project-s:auth-draft"

export function readAuthDraft(): AuthDraft {
  if (typeof window === "undefined") return {}
  try {
    const raw = window.sessionStorage.getItem(KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return typeof parsed === "object" && parsed !== null ? (parsed as AuthDraft) : {}
  } catch {
    return {}
  }
}

export function writeAuthDraft(draft: AuthDraft): void {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(draft))
  } catch {
    // Storage can be blocked (private mode). Draft saving is best effort.
  }
}

export function clearAuthDraft(): void {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.removeItem(KEY)
  } catch {
    // Ignore blocked storage.
  }
}
