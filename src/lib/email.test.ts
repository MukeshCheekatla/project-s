import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { sendEmail } from './email'

const message = {
  to: 'person@example.com',
  subject: 'Reset your Project S password',
  text: 'Reset: https://example.test/reset-password/secret-token',
}

let fetchMock: ReturnType<typeof vi.fn>
let warnSpy: ReturnType<typeof vi.spyOn>
let savedEnv: Record<string, string | undefined>

function setEnv(values: Record<string, string | undefined>) {
  for (const key of ['RESEND_API_KEY', 'EMAIL_FROM', 'MAIL_FROM', 'MAIL_PROVIDER']) {
    if (values[key] === undefined) delete process.env[key]
    else process.env[key] = values[key]
  }
}

beforeEach(() => {
  savedEnv = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_FROM: process.env.EMAIL_FROM,
    MAIL_FROM: process.env.MAIL_FROM,
    MAIL_PROVIDER: process.env.MAIL_PROVIDER,
  }
  delete (globalThis as { __env__?: unknown }).__env__
  setEnv({})
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  setEnv(savedEnv)
  delete (globalThis as { __env__?: unknown }).__env__
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('sendEmail', () => {
  it('does not call fetch and returns not-configured when env is missing', async () => {
    await expect(sendEmail(message)).resolves.toEqual({ sent: false, reason: 'not-configured' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('treats a lone API key (no from address) as not-configured and never logs the body', async () => {
    process.env.RESEND_API_KEY = 're_test_secret'
    await expect(sendEmail(message)).resolves.toEqual({ sent: false, reason: 'not-configured' })
    expect(fetchMock).not.toHaveBeenCalled()
    const logged = warnSpy.mock.calls.map((call) => JSON.stringify(call)).join('\n')
    expect(logged).toContain(message.to)
    expect(logged).toContain(message.subject)
    expect(logged).not.toContain(message.text)
    expect(logged).not.toContain('re_test_secret')
  })

  it('posts to Resend with auth header, from, to, subject and bodies when configured', async () => {
    process.env.RESEND_API_KEY = 're_test_secret'
    process.env.EMAIL_FROM = 'Project S <no-reply@example.com>'
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: 'email_1' }), { status: 201 }))

    await expect(
      sendEmail({ ...message, html: '<p>Reset</p>' }),
    ).resolves.toEqual({ sent: true })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.resend.com/emails')
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({
      Authorization: 'Bearer re_test_secret',
      'Content-Type': 'application/json',
    })
    expect(JSON.parse(init.body as string)).toEqual({
      from: 'Project S <no-reply@example.com>',
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: '<p>Reset</p>',
    })
  })

  it('returns sent:false without throwing when the provider responds 500', async () => {
    process.env.RESEND_API_KEY = 're_test_secret'
    process.env.EMAIL_FROM = 'Project S <no-reply@example.com>'
    fetchMock.mockResolvedValue(new Response('upstream error', { status: 500 }))

    await expect(sendEmail(message)).resolves.toEqual({ sent: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('returns sent:false without throwing when fetch itself rejects', async () => {
    process.env.RESEND_API_KEY = 're_test_secret'
    process.env.EMAIL_FROM = 'Project S <no-reply@example.com>'
    fetchMock.mockRejectedValue(new Error('network down'))

    await expect(sendEmail(message)).resolves.toEqual({ sent: false })
  })
})

describe('sendEmail via Cloudflare binding', () => {
  function installBinding(send: ReturnType<typeof vi.fn>) {
    ;(globalThis as { __env__?: unknown }).__env__ = { EMAIL: { send } }
  }

  it('uses the EMAIL binding when present, with parsed from address and no fetch', async () => {
    const send = vi.fn().mockResolvedValue({ messageId: 'cf-1' })
    installBinding(send)
    process.env.EMAIL_FROM = 'Project S <no-reply@verified.example>'

    await expect(sendEmail(message)).resolves.toEqual({ sent: true })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({
      from: { name: 'Project S', email: 'no-reply@verified.example' },
      to: message.to,
      subject: message.subject,
      text: message.text,
    })
  })

  it('returns not-configured when MAIL_PROVIDER=cloudflare but no binding exists', async () => {
    process.env.MAIL_PROVIDER = 'cloudflare'
    process.env.EMAIL_FROM = 'no-reply@verified.example'
    process.env.RESEND_API_KEY = 're_test_secret'

    await expect(sendEmail(message)).resolves.toEqual({ sent: false, reason: 'not-configured' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns sent:false without throwing when the binding send rejects', async () => {
    const send = vi.fn().mockRejectedValue(new Error('E_RECIPIENT_PLAN_RESTRICTED'))
    installBinding(send)
    process.env.EMAIL_FROM = 'no-reply@verified.example'

    await expect(sendEmail(message)).resolves.toEqual({ sent: false })
  })
})
