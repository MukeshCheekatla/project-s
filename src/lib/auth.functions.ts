import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'
import { auth } from '@/lib/auth'

export const getSession = createServerFn({ method: 'GET' })
  .validator(() => ({}))
  .handler(async () => {
  return auth.api.getSession({ headers: getRequestHeaders() })
})

export const getSidebarDefaultOpen = createServerFn({ method: 'GET' })
  .validator(() => ({}))
  .handler(async () => {
  const raw = getRequestHeaders().get('cookie') ?? ''
  const value = raw
    .split('; ')
    .find((row) => row.startsWith('sidebar_state='))
    ?.split('=')[1]
  return value !== 'false'
})

export const ensureSession = createServerFn({ method: 'GET' })
  .validator(() => ({}))
  .handler(async () => {
  const session = await auth.api.getSession({ headers: getRequestHeaders() })

  if (!session) {
    throw new Error('Unauthorized')
  }

  return session
})
