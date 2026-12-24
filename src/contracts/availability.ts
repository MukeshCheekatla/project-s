import { z } from 'zod'

/**
 * The one declaration of consultant availability. Drizzle enums, server
 * functions and MCP tools all derive from this tuple; nothing re-lists it.
 */
export const AVAILABILITY_VALUES = ['available', 'on_project', 'on_hold', 'unavailable'] as const

export const availabilitySchema = z.enum(AVAILABILITY_VALUES)

/** List filters add 'all' on top of the persisted values. */
export const availabilityFilterSchema = z.enum(['all', ...AVAILABILITY_VALUES])
