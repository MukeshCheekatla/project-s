import { z } from 'zod'

/** The one declaration of what a recorded consent authorizes. */
export const CONSENT_SCOPE_VALUES = ['representation', 'submission'] as const

export const consentScopeSchema = z.enum(CONSENT_SCOPE_VALUES)
