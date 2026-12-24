import type { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it } from 'vitest'

import { registerPrompts } from './prompts'

type CapturedPrompt = {
  config: { title?: string; description?: string; argsSchema?: unknown }
  handler: (args: Record<string, string | undefined>) => {
    messages: Array<{ role: string; content: { type: string; text: string } }>
  }
}

function capturePrompts() {
  const prompts = new Map<string, CapturedPrompt>()
  const server = {
    registerPrompt(name: string, config: CapturedPrompt['config'], handler: CapturedPrompt['handler']) {
      prompts.set(name, { config, handler })
      return { enable() {}, disable() {}, remove() {} }
    },
  } as unknown as McpServer
  registerPrompts(server)
  return prompts
}

function promptText(prompts: Map<string, CapturedPrompt>, name: string, args: Record<string, string | undefined> = {}): string {
  const prompt = prompts.get(name)
  if (!prompt) throw new Error('Prompt was not registered: ' + name)
  return prompt.handler(args).messages[0]?.content.text ?? ''
}

describe('registerPrompts', () => {
  it('registers the workflow prompts including daily_employer_briefing', () => {
    const prompts = capturePrompts()
    expect([...prompts.keys()].sort()).toEqual([
      'bench_shortlist',
      'compliant_submission',
      'daily_employer_briefing',
      'onboarding',
      'pipeline_review',
      'provenance_audit',
    ])
  })

  it('daily_employer_briefing with a month guides scoreboard, alerts, pipeline and expiries', () => {
    const text = promptText(capturePrompts(), 'daily_employer_briefing', { month: '2026-11' })
    expect(text).toContain('for 2026-11')
    expect(text).toContain('get_scoreboard with month 2026-11')
    expect(text).toContain('list_notifications')
    expect(text).toContain('list_submissions')
    expect(text).toContain('list_requirements')
    expect(text).toContain('expiring soonest')
  })

  it('daily_employer_briefing without a month defaults to the current month', () => {
    const text = promptText(capturePrompts(), 'daily_employer_briefing')
    expect(text).toContain('get_scoreboard for the current month')
    expect(text).not.toContain('2026-')
  })
})
