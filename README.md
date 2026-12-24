<p align="center">
  <a href="https://projects.mailchecker.workers.dev" target="_blank">
    <img src="public/logo.svg" alt="Project S" width="320" height="320" style="max-width: 100%;">
  </a>
</p>

# Project S

Project S is the shared workspace where bench sales and technical recruiting teams meet: requirements are posted on one side, consultant profiles are searched on the other, and both sides work the same roles in the same place.

- [x] Requirements with public job pages ([live demo](https://projects.mailchecker.workers.dev))
- [x] Bench profiles: skills, rates, availability, work authorizations
- [x] Teams with owner / admin / member roles, Bench Sales and Technical Recruiting desks inside each company
- [x] MCP server (HTTP + stdio) so agents can search and act in chat
- [x] BM25 edge search with typo tolerance, filters, and facets
- [x] Operator console for company approval, suspension, and audit

<p align="center">
  <a href="https://github.com/MukeshCheekatla/project-s/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/MukeshCheekatla/project-s/ci.yml?branch=main" alt="Build status"></a>
  <a href="https://github.com/MukeshCheekatla/project-s/actions/workflows/deploy.yml"><img src="https://img.shields.io/github/actions/workflow/status/MukeshCheekatla/project-s/deploy.yml?branch=main" alt="Deploy status"></a>
  <a href="https://github.com/MukeshCheekatla/project-s/stargazers"><img src="https://img.shields.io/github/stars/MukeshCheekatla/project-s?style=social" alt="GitHub stars"></a>
</p>

---

## Documentation

For the live product, visit [projects.mailchecker.workers.dev](https://projects.mailchecker.workers.dev).

In-repo references:

- [Deployment on Cloudflare](docs/deployment-cloudflare.md) — Wrangler runbook, bindings, rollback
- [MCP product](docs/mcp-product.md) — agent surface and auth model
- [Decisions](docs/DECISIONS.md) — why the stack looks the way it does (including Drizzle over Prisma: Workers-friendly SQL with no native engine binary)
- [Glossary](GLOSSARY.md) — domain vocabulary

## Quick start

Prerequisites: Node 24, pnpm 10, PostgreSQL.

```bash
git clone https://github.com/MukeshCheekatla/project-s.git
cd project-s
pnpm install
cp .env.example .env
pnpm db:migrate
pnpm dev
```

## How it works

Project S does not process RTR, submissions, or placements — those stay in each firm's own systems. It is the coordination layer in front of them: both sides of a staffing deal see the same requirements and profiles, and the MCP server lets an agent do the searching and summarizing in chat.

**Architecture**

- [TanStack Start](https://tanstack.com/start) — server-rendered React on Cloudflare Workers, Postgres reached through Hyperdrive
- [Drizzle ORM](https://orm.drizzle.team) — typed SQL with migrations in [`drizzle/`](drizzle/)
- [`packages/edge-search-*`](packages/) — BM25 search core and in-memory backend, built on install
- [`src/mcp/`](src/mcp/) — MCP server with per-user tokens, mirroring the web app's tool surface

Every server function resolves team and user from the session; clients never supply ownership. Module boundaries are enforced in CI (`pnpm lint:boundaries`).

## Community & Support

- [GitHub Discussions](https://github.com/MukeshCheekatla/project-s/discussions) — questions and best-practice discussion.
- [GitHub Issues](https://github.com/MukeshCheekatla/project-s/issues) — bugs and feature requests.

## Contributing

This is a private codebase. If you are working in it, read [AGENTS.md](AGENTS.md) before submitting changes — it defines the module rules, UI conventions, and the verification suite (`pnpm lint && pnpm typecheck && pnpm test && pnpm build`) that CI repeats.

## License

Private. All rights reserved.