import { describe, expect, it } from 'vitest'

import { parseConsultantDraft, parseRequirementDraft } from './domain'

describe('parseRequirementDraft', () => {
  it('extracts the fields a C2C requirement needs from a pasted JD', () => {
    const parsed = parseRequirementDraft(`
Senior Java Developer
Client: Acme Insurance
Location: Dallas, TX (Hybrid)
Rate: $70/hr on C2C
Visa: H1B or GC EAD, no sponsorship
Experience: 8+ years
Requirements:
- Spring Boot and Kafka
- AWS and Docker
`)
    expect(parsed.title).toBe('Senior Java Developer')
    expect(parsed.skills).toEqual(expect.arrayContaining(['Java', 'Spring Boot', 'Kafka', 'AWS', 'Docker']))
    expect(parsed.location).toContain('Dallas')
    expect(parsed.rateUsd).toBe(70)
    expect(parsed.workMode).toBe('hybrid')
    expect(parsed.employmentType).toBe('c2c')
    expect(parsed.experienceMin).toBe(8)
    expect(parsed.workAuthorization).toContain('No sponsorship')
    expect(parsed.description).toContain('Spring Boot')
  })

  it('skips forwarded-mail headers and greetings when picking a title', () => {
    const parsed = parseRequirementDraft(
      [
        'Hi team,',
        'From: recruiter@acme.example',
        'Sent: Monday, June 1, 2026 9:00 AM',
        'To: bench@staffing.example',
        'Subject: Fwd: Re: QA Automation Engineer',
        '> Please see below',
        'QA Automation Engineer',
        'Skills: Selenium, Java',
        'Remote role, 5+ years.',
      ].join('\n'),
      'Fwd: Re: QA Automation Engineer',
    )
    expect(parsed.title).toBe('QA Automation Engineer')
  })

  it('strips Re/Fwd stacks from the subject fallback title', () => {
    const parsed = parseRequirementDraft(
      ['From: a@b.example', 'Sent: Monday', 'To: bench@example.com'].join('\n'),
      'Re: Fwd: Support Analyst',
    )
    expect(parsed.title).toBe('Support Analyst')
  })

  it('keeps unknown fields null instead of inventing them', () => {
    const parsed = parseRequirementDraft('Need a strong engineer for our team.')
    expect(parsed.rateUsd).toBeNull()
    expect(parsed.location).toBeNull()
    expect(parsed.experienceMin).toBeNull()
    expect(parsed.skills).toEqual([])
  })

  it('parses a pasted JD with title, skills, rate, mode and experience', () => {
    const parsed = parseRequirementDraft(`
Title: Senior React Engineer
Location: Remote
Rate: $85/hr
Remote role with 6-9 years of experience.
Must have React, TypeScript, GraphQL and AWS.
Requirements:
- Build design system components
- Own accessibility reviews
`)
    expect(parsed.title).toBe('Senior React Engineer')
    expect(parsed.skills).toEqual(expect.arrayContaining(['React', 'TypeScript', 'GraphQL', 'AWS']))
    expect(parsed.rateUsd).toBe(85)
    expect(parsed.workMode).toBe('remote')
    expect(parsed.experienceMin).toBe(6)
    expect(parsed.experienceMax).toBe(9)
    expect(parsed.keyRequirements).toEqual([
      'Build design system components',
      'Own accessibility reviews',
    ])
  })
})

describe('parseConsultantDraft', () => {
  it('extracts a consultant profile from resume text', () => {
    const parsed = parseConsultantDraft(`
Priya Raman
Senior Full Stack Developer
Dallas, TX
H1B
10 years of experience
Rate: $65/hr
Skills: React, TypeScript, Node.js, AWS, PostgreSQL
Available immediately.
`)
    expect(parsed.fullName).toBe('Priya Raman')
    expect(parsed.title).toContain('Full Stack')
    expect(parsed.skills).toEqual(expect.arrayContaining(['React', 'TypeScript', 'Node.js', 'AWS', 'PostgreSQL']))
    expect(parsed.location).toContain('Dallas')
    expect(parsed.workAuthorization).toBe('H1B')
    expect(parsed.experienceYears).toBe(10)
    expect(parsed.rateUsd).toBe(65)
    expect(parsed.availability).toBe('available')
    expect(parsed.resumeText).toContain('Priya Raman')
  })

  it('falls back to an explicit name when the first line is not a name', () => {
    const parsed = parseConsultantDraft('PROFESSIONAL SUMMARY\nJava developer with 6 years.', {
      fullName: 'Alex Chen',
    })
    expect(parsed.fullName).toBe('Alex Chen')
    expect(parsed.skills).toContain('Java')
  })
})
