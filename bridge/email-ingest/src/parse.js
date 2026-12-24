/**
 * Minimal MIME parser for inbound JD mail (plain text + multipart/alternative).
 * Purpose-built for the email-ingest bridge: headers (folded + encoded-word),
 * CTE decoding (7bit/8bit/base64/quoted-printable), text/plain preferred with
 * an HTML-strip fallback. Attachments are ignored by design - the app
 * contract is text (see ../README.md).
 */

function decodeBase64(value) {
  const binary = atob(value.replace(/\s+/g, ''));
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

function decodeQuotedPrintable(value) {
  const bytes = [];
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === '=' && i + 2 < value.length && /[0-9a-fA-F]{2}/.test(value.slice(i + 1, i + 3))) {
      bytes.push(parseInt(value.slice(i + 1, i + 3), 16));
      i += 2;
    } else if (value[i] === '=' && value[i + 1] === '\r' && value[i + 2] === '\n') {
      i += 2;
    } else if (value[i] === '=') {
      // soft line break without CRLF handled above; lone '=' kept literally
      bytes.push(61);
    } else {
      bytes.push(value.charCodeAt(i) & 0xff);
    }
  }
  return new TextDecoder('utf-8').decode(Uint8Array.from(bytes));
}

function decodeEncodedWords(value) {
  return value.replace(/=\?[^?\s]+\?([bBqQ])\?([^?]*)\?=/g, (_m, enc, text) => {
    try {
      if (enc.toLowerCase() === 'b') return decodeBase64(text);
      return decodeQuotedPrintable(text.replace(/_/g, ' '));
    } catch {
      return text;
    }
  });
}

function splitHeadBody(raw) {
  const match = /\r\n\r\n|\n\n/.exec(raw);
  if (!match) return { head: raw, body: '' };
  return { head: raw.slice(0, match.index), body: raw.slice(match.index + match[0].length) };
}

function parseHeaders(head) {
  const headers = new Map();
  for (const line of head.replace(/\r\n/g, '\n').split('\n')) {
    if (/^[ \t]/.test(line)) {
      const keys = [...headers.keys()];
      const last = keys[keys.length - 1];
      if (last) headers.set(last, headers.get(last) + ' ' + line.trim());
      continue;
    }
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    if (!headers.has(name)) headers.set(name, line.slice(colon + 1).trim());
  }
  for (const [k, v] of headers) headers.set(k, decodeEncodedWords(v).trim());
  return headers;
}

function charsetDecode(text, headers) {
  const cte = (headers.get('content-transfer-encoding') ?? '').toLowerCase();
  if (cte.includes('base64')) {
    try { return decodeBase64(text); } catch { return text; }
  }
  if (cte.includes('quoted-printable')) return decodeQuotedPrintable(text);
  return text;
}

export function htmlToText(html) {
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
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Split a multipart body on delimiter LINES only: a line consisting of
 * "--boundary" (optionally closed with "--" and trailing padding). The
 * boundary string appearing inside body text (inline or as a prefix of a
 * longer word) is not a delimiter and must not truncate the part.
 */
function splitMultipart(body, boundary) {
  const escaped = boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const delimiter = new RegExp('(?:^|\\n)--' + escaped + '(--)?[ \\t]*(?:\\n|$)', 'g');
  const segments = [];
  let segmentStart = null;
  for (const match of body.matchAll(delimiter)) {
    if (segmentStart !== null) segments.push(body.slice(segmentStart, match.index));
    if (match[1]) {
      segmentStart = null;
      break;
    }
    segmentStart = match.index + match[0].length;
  }
  if (segmentStart !== null) segments.push(body.slice(segmentStart));
  return segments;
}

function textFromPart(partRaw) {
  const { head, body } = splitHeadBody(partRaw);
  const headers = parseHeaders(head);
  const rawType = headers.get('content-type') ?? '';
  const type = rawType.toLowerCase();
  const boundary = /boundary="?([^";]+)"?/.exec(rawType)?.[1]?.trim();
  if (boundary) {
    const pieces = [];
    for (const segment of splitMultipart(body, boundary)) {
      const text = textFromPart(segment.replace(/^\r\n|^\n/, ''));
      if (text) pieces.push(text);
    }
    return pieces.find(Boolean) ?? '';
  }
  const decoded = charsetDecode(body, headers);
  if (type.includes('text/plain')) return decoded.trim();
  if (type.includes('text/html')) return htmlToText(decoded);
  if (!type) return decoded.trim();
  return '';
}

export function parseRawEmail(raw) {
  const normalized = raw.replace(/\r\n/g, '\n');
  const { head } = splitHeadBody(normalized);
  const headers = parseHeaders(head);
  const text = textFromPart(normalized).trim();
  return {
    to: headers.get('to') ?? '',
    from: headers.get('from') ?? '',
    subject: headers.get('subject') ?? '',
    text: text.slice(0, 200_000),
    messageId: headers.get('message-id') ?? undefined,
  };
}