import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'
import { auth } from '@/lib/auth'
import { isOperatorEmail } from './operator'

export const ensureOperator = createServerFn({ method: 'GET' })
  .validator(() => ({}))
  .handler(async () => {
    const session = await auth.api.getSession({ headers: getRequestHeaders() })
    if (!session?.user?.email) throw new Error('Unauthorized')

    if (!isOperatorEmail(session.user.email)) throw new Error('Forbidden: operator access only')

    return session
  })
