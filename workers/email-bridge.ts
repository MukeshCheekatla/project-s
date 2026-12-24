/**
 * Cloudflare Email Worker bridge: inbound mail -> Project S email ingest.
 *
 * Email Routing delivers mail for a team's secret address
 * (req-<token>@<EMAIL_INGEST_DOMAIN>) to this worker. The worker parses the
 * raw MIME message (minimal, dependency-free parser below), then POSTs
 * normalized JSON {to, from?, subject?, text, messageId?} to the app's
 * /api/email-ingest endpoint, authenticated with the shared ingest secret.
 * The app resolves the tenant from the token hash, dedupes redeliveries by
 * message-id, parses the JD and creates a private requirement.
 *
 * Failure policy (deliberate): never throw. A throw from an Email Worker
 * makes Email Routing retry delivery, which can loop on permanent errors.
 * Every failure path logs a fixed message (HTTP status only where relevant)
 * and drops the mail. The `to` localpart is a secret capability token, so
 * it, the mail body, and the secret are never logged.
 *
 * Parser scope: header unfolding + encoded-words, text/plain preferred
 * from (possibly nested) multipart bodies, base64 / quoted-printable
 * decoding, minimal HTML-to-text fallback for HTML-only mail. Attachments
 * are ignored (the app contract is body text). See email-bridge.md.
 */

export interface EmailBridgeEnv {
  EMAIL_INGEST_ENDPOINT_URL?: string
  EMAIL_INGEST_SECRET?: string
}

export interface InboundEmailMessage {
  from: string
  to: string
  raw: ReadableStream<Uint8Array>
}

export interface EmailIngestPayload {
  to: string
  from?: string
  subject?: string
  text: string
  messageId?: string
}

export const MAX_RAW_BYTES = 1_048_576
export const MAX_TEXT_CHARS = 200_000
export const TOKEN_ADDRESS_PATTERN = /^req-[A-Za-z0-9_-]{16,}@/i

const MAX_MIME_DEPTH = 10

function base64Bytes(value: string): Uint8Array {
  const binary = atob(value.replace(/\s+/g, ''))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function quotedPrintableBytes(value: string): Uint8Array {
  const bytes: number[] = []
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i] as string
    if (ch === '=') {
      if (value[i + 1] === '\r' && value[i + 2] === '\n') {
        i += 2
        continue
      }
      if (value[i + 1] === '\n') {
        i += 1
        continue
      }
      const hex = value.slice(i + 1, i + 3)
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        bytes.push(parseInt(hex, 16))
        i += 2
        continue
      }
      bytes.push(0x3d)
      continue
    }
    bytes.push(value.charCodeAt(i) & 0xff)
  }
  return Uint8Array.from(bytes)
}

function decodeBytes(bytes: Uint8Array, charset?: string): string {
  const label = charset?.trim().toLowerCase()
  try {
    return new TextDecoder(label && label.length > 0 ? label : 'utf-8').decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

export function decodeBase64(value: string): string {
  return decodeBytes(base64Bytes(value), 'utf-8')
}

export function decodeQuotedPrintable(value: string): string {
  return decodeBytes(quotedPrintableBytes(value), 'utf-8')
}

/** Decode RFC 2047 encoded-words (=?charset?B|Q?...?=), utf-8 by default. */
export function decodeHeaderValue(value: string): string {
  // Linear whitespace between adjacent encoded-words is not content.
  const joined = value.replace(/(\?=)[ \t]+(=\?)/g, '$1$2')
  return joined.replace(
    /=\?([^?\s]+)\?([bBqQ])\?([^?]*)\?=/g,
    (_match, charset: string, enc: string, text: string) => {
      try {
        if (enc.toLowerCase() === 'b') return decodeBytes(base64Bytes(text), charset)
        return decodeBytes(quotedPrintableBytes(text.replace(/_/g, ' ')), charset)
      } catch {
        return text
      }
    },
  )
}

export function splitHeadBody(raw: string): { head: string; body: string } {
  const match = /\r\n\r\n|\n\n/.exec(raw)
  if (!match) return { head: raw, body: '' }
  return { head: raw.slice(0, match.index), body: raw.slice(match.index + match[0].length) }
}

/** Headers of one MIME entity: lowercase names, first occurrence wins, unfolded + decoded. */
export function parseHeaders(raw: string): Map<string, string> {
  const { head } = splitHeadBody(raw)
  const unfolded = head.replace(/\r?\n[ \t]+/g, ' ')
  const headers = new Map<string, string>()
  for (const line of unfolded.split(/\r?\n/)) {
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const name = line.slice(0, colon).trim().toLowerCase()
    if (!name || headers.has(name)) continue
    headers.set(name, decodeHeaderValue(line.slice(colon + 1).trim()).trim())
  }
  return headers
}

export function cleanSubject(subject: string | undefined): string {
  return (subject ?? '').replace(/\s+/g, ' ').trim()
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/gi, '&')
    .replace(/ +/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function headerParam(value: string | undefined, name: string): string | undefined {
  if (!value) return undefined
  const match = new RegExp(`${name}=("[^"]+"|[^;\\s]+)`, 'i').exec(value)
  if (!match) return undefined
  return (match[1] as string).replace(/^"|"$/g, '')
}

function decodeBody(body: string, contentTransferEncoding: string): string {
  const cte = contentTransferEncoding.toLowerCase()
  if (cte.includes('base64')) {
    try {
      return decodeBase64(body)
    } catch {
      return body
    }
  }
  if (cte.includes('quoted-printable')) return decodeQuotedPrintable(body)
  return body
}

interface TextParts {
  plain: string[]
  html: string[]
}

function collectTextParts(entity: string, parts: TextParts, depth: number): void {
  if (depth > MAX_MIME_DEPTH) return
  const { head, body } = splitHeadBody(entity)
  const headers = parseHeaders(head)
  const contentType = (headers.get('content-type') ?? '').toLowerCase()

  if (contentType.startsWith('multipart/')) {
    const boundary = headerParam(headers.get('content-type'), 'boundary')
    if (!boundary) {
      const text = decodeBody(body, headers.get('content-transfer-encoding') ?? '').trim()
      if (text) parts.plain.push(text)
      return
    }
    const segments = body.split('--' + boundary)
    // segments[0] is the preamble before the first delimiter; the closing
    // delimiter leaves a segment starting with '--'. Both are skipped.
    for (let i = 1; i < segments.length; i += 1) {
      const segment = (segments[i] as string).replace(/^\r?\n/, '')
      if (!segment.trim() || segment.startsWith('--')) continue
      collectTextParts(segment, parts, depth + 1)
    }
    return
  }

  const decoded = decodeBody(body, headers.get('content-transfer-encoding') ?? '')
  if (contentType.includes('text/html')) {
    const text = htmlToText(decoded)
    if (text) parts.html.push(text)
    return
  }
  if (contentType.includes('text/plain') || contentType === '' || !contentType.includes('/')) {
    const text = decoded.trim()
    if (text) parts.plain.push(text)
  }
  // Any other leaf type (attachments, images, ...) is ignored by design.
}

/**
 * Body text of a raw MIME message: text/plain parts joined, else stripped
 * HTML, else the single-part body as-is. Capped at the app's text limit.
 */
export function extractPlainText(raw: string): string {
  const parts: TextParts = { plain: [], html: [] }
  collectTextParts(raw, parts, 0)
  const text = (parts.plain.length > 0 ? parts.plain : parts.html).join('\n\n').trim()
  return text.slice(0, MAX_TEXT_CHARS)
}

function addressOf(value: string): string {
  const match = /<([^>]+)>/.exec(value)
  return (match?.[1] ?? value).trim()
}

/** True for team token addresses: req-<16+ token chars>@<domain> (display name allowed). */
export function isTokenAddress(to: string): boolean {
  const address = addressOf(to)
  if (!TOKEN_ADDRESS_PATTERN.test(address)) return false
  const domain = address.slice(address.indexOf('@') + 1)
  return domain.length > 0 && !/\s/.test(domain) && !domain.includes('@')
}

export function exceedsMaxRawBytes(byteLength: number, limit: number = MAX_RAW_BYTES): boolean {
  return byteLength > limit
}

/** Read a raw message stream to text, or null (stream cancelled) past the size cap. */
export async function readRawLimited(
  raw: ReadableStream<Uint8Array>,
  maxBytes: number = MAX_RAW_BYTES,
): Promise<string | null> {
  const reader = raw.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (exceedsMaxRawBytes(total, maxBytes)) {
        await reader.cancel().catch(() => undefined)
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const all = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    all.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder('utf-8').decode(all)
}

export function buildIngestPayload(input: {
  to: string
  from?: string
  subject?: string
  text: string
  messageId?: string
}): EmailIngestPayload {
  const payload: EmailIngestPayload = {
    to: input.to.trim(),
    text: input.text.slice(0, MAX_TEXT_CHARS),
  }
  const from = input.from?.trim()
  if (from) payload.from = from
  const subject = input.subject?.trim()
  if (subject) payload.subject = subject
  const messageId = input.messageId?.trim().replace(/^<([\s\S]*)>$/, '$1')
  if (messageId) payload.messageId = messageId
  return payload
}

export default {
  async email(message: InboundEmailMessage, env: EmailBridgeEnv): Promise<void> {
    try {
      const to = (message.to ?? '').trim()
      if (!isTokenAddress(to)) {
        console.log('email-bridge: ignored mail for a non-token recipient')
        return
      }

      const endpoint = env.EMAIL_INGEST_ENDPOINT_URL?.trim()
      const secret = env.EMAIL_INGEST_SECRET?.trim()
      if (!endpoint || !secret) {
        console.error('email-bridge: missing EMAIL_INGEST_ENDPOINT_URL or EMAIL_INGEST_SECRET')
        return
      }

      const raw = await readRawLimited(message.raw)
      if (raw === null) {
        console.error('email-bridge: dropped oversized message')
        return
      }

      const headers = parseHeaders(raw)
      const payload = buildIngestPayload({
        to,
        from: message.from || headers.get('from'),
        subject: cleanSubject(headers.get('subject')),
        text: extractPlainText(raw),
        messageId: headers.get('message-id'),
      })
      if (!payload.text.trim()) {
        console.log('email-bridge: dropped mail with no text body')
        return
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${secret}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
      })
      if (!response.ok) {
        console.error(`email-bridge: ingest rejected status=${response.status}`)
        return
      }
      console.log(`email-bridge: accepted status=${response.status}`)
    } catch (error) {
      console.error('email-bridge: failed', error instanceof Error ? error.name : 'unknown error')
    }
  },
}