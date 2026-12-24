import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { parseRawEmail } from '../src/parse.js';

describe('parseRawEmail', () => {
  it('parses a plain text message with folded subject', () => {
    const raw = [
      'To: Inbox <req-abc123@jobs.example.com>',
      'From: Recruiter <r@acme.example>',
      'Subject: Senior Java',
      '\tEngineer role',
      'Message-ID: <m1@acme.example>',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Senior Java Engineer',
      'Skills: Java, AWS',
    ].join('\r\n');
    const parsed = parseRawEmail(raw);
    assert.equal(parsed.to, 'Inbox <req-abc123@jobs.example.com>');
    assert.equal(parsed.subject, 'Senior Java Engineer role');
    assert.equal(parsed.messageId, '<m1@acme.example>');
    assert.match(parsed.text, /Senior Java Engineer/);
  });

  it('prefers the text part of multipart/alternative and decodes base64', () => {
    const textPart = Buffer.from('Go Engineer\nSkills: Go, Kubernetes\n', 'utf8').toString('base64');
    const raw = [
      'To: req-abc123@jobs.example.com',
      'From: talent@globex.example',
      'Subject: Go Engineer',
      'MIME-Version: 1.0',
      'Content-Type: multipart/alternative; boundary="BOUND"',
      '',
      '--BOUND',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      textPart,
      '--BOUND',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Go Engineer</p>',
      '--BOUND--',
    ].join('\r\n');
    const parsed = parseRawEmail(raw);
    assert.match(parsed.text, /Go Engineer/);
    assert.match(parsed.text, /Kubernetes/);
  });

  it('falls back to stripped HTML for HTML-only mail', () => {
    const raw = [
      'To: req-abc123@jobs.example.com',
      'Subject: Data Analyst',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Data Analyst</p><p>Skills: SQL, Python</p>',
    ].join('\r\n');
    const parsed = parseRawEmail(raw);
    assert.match(parsed.text, /^Data Analyst/);
    assert.match(parsed.text, /SQL, Python/);
    assert.doesNotMatch(parsed.text, /<p>/);
  });

  it('decodes encoded-word subjects and quoted-printable bodies', () => {
    const subject = '=?UTF-8?B?' + Buffer.from('Café Engineer', 'utf8').toString('base64') + '?=';
    const raw = [
      'To: req-abc123@jobs.example.com',
      'Subject: ' + subject,
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Caf=C3=A9 role=20here',
    ].join('\r\n');
    const parsed = parseRawEmail(raw);
    assert.equal(parsed.subject, 'Café Engineer');
    assert.match(parsed.text, /Café role here/);
  });

  it('uses the text part of attachment-bearing multipart mail and ignores the PDF part', () => {
    const pdfBody = Buffer.from('PDF-JD-CONTENT-MUST-NOT-APPEAR', 'utf8').toString('base64');
    const raw = [
      'To: req-abc123@jobs.example.com',
      'From: talent@globex.example',
      'Subject: Platform Engineer',
      'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="MIX"',
      '',
      '--MIX',
      'Content-Type: multipart/alternative; boundary="ALT"',
      '',
      '--ALT',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Platform Engineer',
      'Skills: AWS, Terraform',
      '--ALT',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Platform Engineer</p>',
      '--ALT--',
      '--MIX',
      'Content-Type: application/pdf; name="jd.pdf"',
      'Content-Transfer-Encoding: base64',
      'Content-Disposition: attachment; filename="jd.pdf"',
      '',
      pdfBody,
      '--MIX--',
    ].join('\r\n');
    const parsed = parseRawEmail(raw);
    assert.match(parsed.text, /Platform Engineer/);
    assert.match(parsed.text, /AWS, Terraform/);
    assert.doesNotMatch(parsed.text, /PDF-JD-CONTENT-MUST-NOT-APPEAR/);
  });

  it('tolerates missing To, From, Subject and Message-ID headers', () => {
    const raw = [
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Body-only JD text',
      'Skills: Python, SQL',
    ].join('\r\n');
    const parsed = parseRawEmail(raw);
    assert.equal(parsed.to, '');
    assert.equal(parsed.from, '');
    assert.equal(parsed.subject, '');
    assert.equal(parsed.messageId, undefined);
    assert.match(parsed.text, /Body-only JD text/);
    assert.match(parsed.text, /Skills: Python, SQL/);
  });

  it('does not treat a boundary substring inside the body as a delimiter', () => {
    const raw = [
      'To: req-abc123@jobs.example.com',
      'From: talent@globex.example',
      'Subject: Platform Engineer',
      'MIME-Version: 1.0',
      'Content-Type: multipart/alternative; boundary="BOUND"',
      '',
      '--BOUND',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Platform Engineer',
      'Note: the marker --BOUND appears inline in this JD body.',
      '--BOUNDARY-MARKER is not a delimiter line.',
      'Skills: AWS, Terraform',
      '--BOUND',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Platform Engineer</p>',
      '--BOUND--',
    ].join('\r\n');
    const parsed = parseRawEmail(raw);
    assert.match(parsed.text, /appears inline in this JD body/);
    assert.match(parsed.text, /--BOUNDARY-MARKER is not a delimiter line\./);
    assert.match(parsed.text, /Skills: AWS, Terraform/);
  });
});