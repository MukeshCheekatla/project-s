import { z } from 'zod'

/** The checklist shown under every password field. Order = display order. */
export const PASSWORD_RULES = [
  { id: 'length', label: '8 or more characters', message: 'Use at least 8 characters.', test: (value: string) => value.length >= 8 },
  { id: 'upper', label: 'Capital letter', message: 'Add a capital letter.', test: (value: string) => /[A-Z]/.test(value) },
  { id: 'lower', label: 'Small letter', message: 'Add a small letter.', test: (value: string) => /[a-z]/.test(value) },
  { id: 'number', label: 'Number', message: 'Add a number.', test: (value: string) => /[0-9]/.test(value) },
  { id: 'symbol', label: 'Symbol', message: 'Add a symbol.', test: (value: string) => /[^A-Za-z0-9]/.test(value) },
] as const

/** One Zod rule shared by the server schemas and the forms (no second copy). */
export const passwordSchema = z
  .string()
  .max(128, 'Use 128 characters or fewer.')
  .superRefine((value, ctx) => {
    for (const rule of PASSWORD_RULES) {
      if (!rule.test(value)) {
        ctx.addIssue({ code: 'custom', message: rule.message })
      }
    }
  })

/** First rule the password breaks, or null when it is acceptable. */
export function passwordError(value: string): string | null {
  const result = passwordSchema.safeParse(value)
  return result.success
    ? null
    : (result.error.issues[0]?.message ?? 'Choose a stronger password.')
}
