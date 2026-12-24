import { describe, expect, it } from 'vitest'

import {
  MAX_RAW_BYTES,
  MAX_TEXT_CHARS,
  buildIngestPayload,
  cleanSubject,
  decodeHeaderValue,
  decodeQuotedPrintable,
  exceedsMaxRawBytes,
  extractPlainText,
  isTokenAddress,
  parseHeaders,
} from './email-bridge'

const TOKEN = '0123456789abcdef0123456789abcdef'
const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64')

describe('parseHeaders', () => {
  it('unfolds folded lines and lowercases names', () => {
    const raw = [
      'From: Hiring Manager <hm@acme.example>',
      'Subject: Senior React',
      '\tDeveloper (Remote)',
      `Message-ID: <abc123@mail.example>`,
      '',
      'body',
    ].join('\r\n')
    const headers = parseHeaders(raw)
    expect(headers.get('from')).toBe('Hiring Manager <hm@acme.example>')
    expect(headers.get('subject')).toBe('Senior React Developer (Remote)')
    expect(headers.get('message-id')).toBe('<abc123@mail.example>')
  })

  it('keeps the first occurrence of a repeated header', () => {
    const headers = parseHeaders('X-Tag: one\r\nX-Tag: two\r\n\r\n')
    expect(headers.get('x-tag')).toBe('one')
  })

  it('decodes an encoded-word subject in place', () => {
    const raw = `Subject: =?utf-8?B?${b64('Senior React Dev')}?=\r\n\r\n`
    expect(parseHeaders(raw).get('subject')).toBe('Senior React Dev')
  })
})

describe('decodeHeaderValue', () => {
  it('decodes base64 encoded-words', () => {
    expect(decodeHeaderValue(`=?utf-8?B?${b64('Hello World')}?=`)).toBe('Hello World')
  })

  it('decodes Q encoded-words (underscore = space, =XX bytes)', () => {
    expect(decodeHeaderValue('=?utf-8?Q?Senior_Dev_=E2=80=94_Remote?=')).toBe(
      'Senior Dev \u2014 Remote',
    )
  })

  it('joins adjacent encoded-words without the separating space', () => {
    const value = `=?utf-8?B?${b64('Senior ')}?= =?utf-8?B?${b64('React')}?=`
    expect(decodeHeaderValue(value)).toBe('Senior React')
  })

  it('leaves plain values untouched', () => {
    expect(decodeHeaderValue('Plain subject: 40% remote')).toBe('Plain subject: 40% remote')
  })
})

describe('decodeQuotedPrintable', () => {
  it('decodes =XX bytes and soft line breaks', () => {
    expect(decodeQuotedPrintable('Hello=20World=\r\nNext =E2=80=94 done')).toBe(
      'Hello WorldNext \u2014 done',
    )
  })

  it('keeps a lone trailing = literally', () => {
    expect(decodeQuotedPrintable('trailing =')).toBe('trailing =')
  })
})

describe('extractPlainText', () => {
  it('treats a single-part message (no boundary) as plain text', () => {
    const raw = 'From: a@acme.example\r\nSubject: JD\r\n\r\nNeed a React developer.\r\n'
    expect(extractPlainText(raw)).toBe('Need a React developer.')
  })

  it('prefers the base64 text/plain part over the HTML part', () => {
    const raw = [
      'From: a@acme.example',
      'Content-Type: multipart/alternative; boundary="B"',
      '',
      '--B',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      b64('Need a senior React developer for 6 months.'),
      '--B',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>HTML version that must not win</p>',
      '--B--',
      '',
    ].join('\r\n')
    expect(extractPlainText(raw)).toBe('Need a senior React developer for 6 months.')
  })

  it('decodes a quoted-printable text/plain part', () => {
    const raw = [
      'Content-Type: multipart/alternative; boundary=B',
      '',
      '--B',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Need a React dev=\r\neloper =E2=80=94 remote',
      '--B--',
    ].join('\r\n')
    expect(extractPlainText(raw)).toBe('Need a React developer \u2014 remote')
  })

  it('falls back to stripped HTML when there is no plain part', () => {
    const raw = [
      'Content-Type: multipart/alternative; boundary=B',
      '',
      '--B',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Need a <b>React</b> developer.</p>',
      '--B--',
    ].join('\r\n')
    expect(extractPlainText(raw)).toBe('Need a React developer.')
  })

  it('ignores attachment parts', () => {
    const raw = [
      'Content-Type: multipart/mixed; boundary=B',
      '',
      '--B',
      'Content-Type: text/plain',
      '',
      'JD in the body.',
      '--B',
      'Content-Type: application/pdf',
      'Content-Transfer-Encoding: base64',
      '',
      b64('%PDF-fake'),
      '--B--',
    ].join('\r\n')
    expect(extractPlainText(raw)).toBe('JD in the body.')
  })
})

describe('isTokenAddress', () => {
  it('accepts req-<token>@domain, bare or in angle brackets', () => {
    expect(isTokenAddress(`req-${TOKEN}@jobs.example.com`)).toBe(true)
    expect(isTokenAddress(`Hiring <req-${TOKEN}@jobs.example.com>`)).toBe(true)
    expect(isTokenAddress(`REQ-${TOKEN}@jobs.example.com`)).toBe(true)
  })

  it('rejects short tokens, non-token localparts, and missing domains', () => {
    expect(isTokenAddress('req-short@jobs.example.com')).toBe(false)
    expect(isTokenAddress('jobs@jobs.example.com')).toBe(false)
    expect(isTokenAddress(`req-${TOKEN}`)).toBe(false)
    expect(isTokenAddress(`req-${TOKEN}@`)).toBe(false)
    expect(isTokenAddress('')).toBe(false)
  })
})

describe('limits and payload', () => {
  it('flags only byte counts past the raw cap', () => {
    expect(exceedsMaxRawBytes(MAX_RAW_BYTES)).toBe(false)
    expect(exceedsMaxRawBytes(MAX_RAW_BYTES + 1)).toBe(true)
  })

  it('caps extracted text at the app text limit', () => {
    expect(extractPlainText(`\r\n\r\n${'x'.repeat(MAX_TEXT_CHARS + 10)}`).length).toBe(
      MAX_TEXT_CHARS,
    )
  })

  it('omits empty optional fields and strips <> around message-id', () => {
    const payload = buildIngestPayload({
      to: `req-${TOKEN}@jobs.example.com`,
      from: '  ',
      subject: '',
      text: 'JD text',
      messageId: '<abc@mail.example>',
    })
    expect(payload).toEqual({
      to: `req-${TOKEN}@jobs.example.com`,
      text: 'JD text',
      messageId: 'abc@mail.example',
    })
  })
})

describe('cleanSubject', () => {
  it('trims and collapses whitespace', () => {
    expect(cleanSubject('  Senior   React\n\tDev ')).toBe('Senior React Dev')
    expect(cleanSubject(undefined)).toBe('')
  })
})