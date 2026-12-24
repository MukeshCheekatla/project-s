import { describe, expect, it, vi } from 'vitest'
import { McpAuthError, bearerHeaders, hashToken, type McpTokenStore } from './auth'
import { readTeamResource, type ResourceKind } from './resources'
import type { CompanyProfile } from '@/features/tenancy/server'

// Employer-token acceptance reads through the real services; stub them empty
// so the role gate (not the database) is what is under test.
vi.mock('@/features/candidates/server', () => ({ listCandidateRecords: vi.fn(async () => []) }))
vi.mock('@/features/requirements/server', () => ({ listRequirementRecords: vi.fn(async () => []) }))
vi.mock('@/features/submissions/server', () => ({ listSubmissionRecords: vi.fn(async () => []) }))

const notificationMocks = vi.hoisted(() => ({
  listNotificationRecords: vi.fn(async () => ({
    items: [
      {
        id: 'n-1',
        kind: 'job_alert',
        title: 'New Java job',
        body: 'Senior Java Developer matched your alert',
        alertId: 'a-1',
        requirementId: 'r-1',
        readAt: null,
        createdAt: new Date('2026-12-16T10:00:00.000Z'),
      },
    ],
    nextCursor: 'cursor-1',
  })),
}))
const alertMocks = vi.hoisted(() => ({
  listAlertRecords: vi.fn(async () => [
    {
      id: 'alert-1',
      teamId: 'team-a',
      ownerId: 'user-1',
      name: 'Java jobs',
      query: 'Java',
      filters: { location: 'Remote' },
      active: true,
      matchCount: 3,
      lastNotifiedAt: new Date('2026-12-15T09:30:00.000Z'),
      createdAt: new Date('2026-12-10T08:00:00.000Z'),
      updatedAt: new Date('2026-12-14T12:00:00.000Z'),
    },
  ]),
}))
vi.mock('@/features/alerts/server', () => ({
  listNotificationRecords: notificationMocks.listNotificationRecords,
  listAlertRecords: alertMocks.listAlertRecords,
}))

const benchMocks = vi.hoisted(() => ({
  listBenchRecords: vi.fn(async () => [
    {
      id: 'bench-1',
      name: 'Bench',
      fields: [{ key: 'fullName', label: 'Name', type: 'text', options: [], hidden: false }],
      position: 0,
    },
  ]),
}))
vi.mock('@/features/bench/server', () => ({ listBenchRecords: benchMocks.listBenchRecords }))

const profileMocks = vi.hoisted(() => ({
  getCompanyProfileForUser: vi.fn(async (): Promise<CompanyProfile | null> => ({
    companyId: 'team-a',
    companyName: 'Acme',
    role: 'member',
    productRole: null,
    name: 'Ada Lovelace',
    email: 'ada@acme.test',
  })),
}))
vi.mock('@/features/tenancy/server', () => ({ getCompanyProfileForUser: profileMocks.getCompanyProfileForUser }))

const teamMocks = vi.hoisted(() => ({
  resolveTeamScope: vi.fn(async () => ({
    teamId: 'team-a',
    userId: 'user-1',
    role: 'member',
    teamName: 'Acme',
    domain: 'acme.test',
    domains: ['acme.test', 'acme.example'],
    websiteUrl: 'https://acme.test',
    linkedinUrl: 'https://www.linkedin.com/company/acme',
    profileComplete: true,
  })),
}))
vi.mock('@/features/teams/server', () => ({ resolveTeamScope: teamMocks.resolveTeamScope }))

const raw = 'tl_test_token'

function storeWithRole(role: string, companyRole = 'member'): McpTokenStore {
  return {
    async findByTokenHash() {
      return {
        id: 'tok-1',
        teamId: 'team-a',
        userId: 'user-1',
        tokenHash: hashToken(raw),
        role,
        revokedAt: null,
        companyRole,
      }
    },
  }
}

const kinds: ResourceKind[] = ['consultants', 'requirements', 'pending-approvals']
const deniedRoles = ['seeker', 'consultant', 'registry_peer', 'operator']

describe('readTeamResource employer token', () => {
  for (const kind of kinds) {
    it('accepts an employer token on ' + kind, async () => {
      await expect(readTeamResource(kind, bearerHeaders(raw), storeWithRole('employer'))).resolves.toEqual([])
    })
  }
})

describe('readTeamResource notifications', () => {
  it('accepts an employer token and passes items/nextCursor through with ISO dates', async () => {
    const result = await readTeamResource('notifications', bearerHeaders(raw), storeWithRole('employer'))
    expect(result).toEqual({
      items: [
        {
          id: 'n-1',
          kind: 'job_alert',
          title: 'New Java job',
          body: 'Senior Java Developer matched your alert',
          alertId: 'a-1',
          requirementId: 'r-1',
          readAt: null,
          createdAt: '2026-12-16T10:00:00.000Z',
        },
      ],
      nextCursor: 'cursor-1',
    })
    expect(notificationMocks.listNotificationRecords).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-a', userId: 'user-1' }),
      25,
    )
  })

  it('accepts consultant and operator tokens (personal inbox tool set)', async () => {
    await expect(readTeamResource('notifications', bearerHeaders(raw), storeWithRole('consultant'))).resolves.toBeDefined()
    await expect(readTeamResource('notifications', bearerHeaders(raw), storeWithRole('operator'))).resolves.toBeDefined()
  })

  it('refuses seeker and registry_peer tokens on notifications', async () => {
    for (const role of ['seeker', 'registry_peer']) {
      let caught: unknown
      try {
        await readTeamResource('notifications', bearerHeaders(raw), storeWithRole(role))
      } catch (error) {
        caught = error
      }
      expect(caught, role).toBeInstanceOf(McpAuthError)
      expect((caught as McpAuthError).code, role).toBe('forbidden')
    }
  })
})

describe('readTeamResource benches', () => {
  it('accepts employer and bsr tokens with id/name/fields passthrough', async () => {
    for (const role of ['employer', 'bsr']) {
      const result = await readTeamResource('benches', bearerHeaders(raw), storeWithRole(role))
      expect(result, role).toEqual({
        items: [
          {
            id: 'bench-1',
            name: 'Bench',
            fields: [{ key: 'fullName', label: 'Name', type: 'text', options: [], hidden: false }],
          },
        ],
      })
    }
    expect(benchMocks.listBenchRecords).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-a', userId: 'user-1' }),
    )
  })

  it('refuses consultant, seeker and operator tokens on benches', async () => {
    for (const role of ['consultant', 'seeker', 'operator']) {
      let caught: unknown
      try {
        await readTeamResource('benches', bearerHeaders(raw), storeWithRole(role))
      } catch (error) {
        caught = error
      }
      expect(caught, role).toBeInstanceOf(McpAuthError)
      expect((caught as McpAuthError).code, role).toBe('forbidden')
    }
  })
})

describe('readTeamResource alerts', () => {
  it('accepts employer and bsr tokens and passes items (incl. match stats) through with ISO dates', async () => {
    for (const role of ['employer', 'bsr']) {
      const result = await readTeamResource('alerts', bearerHeaders(raw), storeWithRole(role))
      expect(result, role).toEqual({
        items: [
          {
            id: 'alert-1',
            name: 'Java jobs',
            query: 'Java',
            filters: { location: 'Remote' },
            active: true,
            matchCount: 3,
            lastNotifiedAt: '2026-12-15T09:30:00.000Z',
            createdAt: '2026-12-10T08:00:00.000Z',
            updatedAt: '2026-12-14T12:00:00.000Z',
          },
        ],
      })
    }
    expect(alertMocks.listAlertRecords).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-a', userId: 'user-1' }),
    )
  })

  it('accepts consultant and operator tokens (personal alerts tool set)', async () => {
    await expect(readTeamResource('alerts', bearerHeaders(raw), storeWithRole('consultant'))).resolves.toBeDefined()
    await expect(readTeamResource('alerts', bearerHeaders(raw), storeWithRole('operator'))).resolves.toBeDefined()
  })

  it('refuses seeker and registry_peer tokens on alerts', async () => {
    for (const role of ['seeker', 'registry_peer']) {
      let caught: unknown
      try {
        await readTeamResource('alerts', bearerHeaders(raw), storeWithRole(role))
      } catch (error) {
        caught = error
      }
      expect(caught, role).toBeInstanceOf(McpAuthError)
      expect((caught as McpAuthError).code, role).toBe('forbidden')
    }
  })
})

describe('readTeamResource profile', () => {
  const expected = { id: 'user-1', name: 'Ada Lovelace', email: 'ada@acme.test', nickname: 'Acme' }

  it('accepts employer and bsr tokens with get_profile passthrough', async () => {
    for (const role of ['employer', 'bsr']) {
      const result = await readTeamResource('profile', bearerHeaders(raw), storeWithRole(role))
      expect(result, role).toEqual(expected)
    }
    expect(profileMocks.getCompanyProfileForUser).toHaveBeenCalledWith('user-1')
  })

  it('accepts a company-owner-scoped token', async () => {
    await expect(
      readTeamResource('profile', bearerHeaders(raw), storeWithRole('bsr', 'owner')),
    ).resolves.toEqual(expected)
  })

  it('mirrors get_profile roles (MCP_ROLES): every other role incl. seeker/registry_peer accepted', async () => {
    for (const role of ['tr', 'consultant', 'operator', 'seeker', 'registry_peer']) {
      const result = await readTeamResource('profile', bearerHeaders(raw), storeWithRole(role))
      expect(result, role).toEqual(expected)
    }
  })

  it('omits optional keys when there is no company membership (get_profile parity)', async () => {
    profileMocks.getCompanyProfileForUser.mockResolvedValueOnce(null)
    await expect(
      readTeamResource('profile', bearerHeaders(raw), storeWithRole('employer')),
    ).resolves.toEqual({ id: 'user-1' })
  })
})

describe('readTeamResource team', () => {
  const expected = {
    teamId: 'team-a',
    userId: 'user-1',
    role: 'member',
    teamName: 'Acme',
    domain: 'acme.test',
    domains: ['acme.test', 'acme.example'],
    websiteUrl: 'https://acme.test',
    linkedinUrl: 'https://www.linkedin.com/company/acme',
    profileComplete: true,
  }

  it('accepts employer and bsr tokens with get_team_profile passthrough', async () => {
    for (const role of ['employer', 'bsr']) {
      const result = await readTeamResource('team', bearerHeaders(raw), storeWithRole(role))
      expect(result, role).toEqual(expected)
    }
    expect(teamMocks.resolveTeamScope).toHaveBeenCalledWith('user-1')
  })

  it('accepts operator tokens (get_team_profile tool set)', async () => {
    await expect(readTeamResource('team', bearerHeaders(raw), storeWithRole('operator'))).resolves.toEqual(expected)
  })

  it('refuses consultant, seeker and registry_peer tokens on team', async () => {
    for (const role of ['consultant', 'seeker', 'registry_peer']) {
      let caught: unknown
      try {
        await readTeamResource('team', bearerHeaders(raw), storeWithRole(role))
      } catch (error) {
        caught = error
      }
      expect(caught, role).toBeInstanceOf(McpAuthError)
      expect((caught as McpAuthError).code, role).toBe('forbidden')
    }
  })
})

describe('readTeamResource role gate', () => {
  for (const kind of kinds) {
    for (const role of deniedRoles) {
      it('refuses role ' + role + ' on ' + kind + ' before any data read', async () => {
        let caught: unknown
        try {
          await readTeamResource(kind, bearerHeaders(raw), storeWithRole(role))
        } catch (error) {
          caught = error
        }
        expect(caught).toBeInstanceOf(McpAuthError)
        expect((caught as McpAuthError).code).toBe('forbidden')
      })
    }
  }
})
