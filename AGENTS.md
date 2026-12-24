# Agent instructions — Project S

## Project
TanStack Start + React 19 + Tailwind v4 + shadcn/ui + `@ui-sdk/react` wrappers, **Drizzle ORM +
PostgreSQL**, **Better Auth**, **pnpm only** (no npm), Node 24. **TypeScript strict.**

## Core product idea (read first — do not re-frame)

- **Project S controls nothing about RTR/submissions/placements; it's one
  shared C2C workspace: bench side drops spreadsheets/Drive, TR side
  posts/uploads/searches/connects here.** We cannot change how firms do RTR,
  submissions or placements. `create_submission` records a workspace note;
  it delivers nothing.
- **Project S is WhatsApp for bench+TR, LinkedIn for their work, and ChatGPT
  to chat and work**: coordination/messaging between firms, professional work
  identity + reputation, and an AI agent (MCP) that does the work in chat.
- See `GLOSSARY.md` (Submission) and `docs/mcp-product.md`.

## Rules (non-negotiable)
- Business logic in the feature module's implementation files (`service.ts` and its splits), **never** in route components. Routes are thin and import only entry points.
- **Every mutation validated with Zod at the server boundary; every resource access authorized
  server-side; `teamId`/`ownerId` always from session, never client input.** No cross-team reads.
- shadcn conventions: `cn()`, **semantic tokens only**, no raw colors, no arbitrary values, no inline
  styles, no page-local restyling; `h-9` controls / `h-8` table cells; `gap-*` not `space-*`;
  `size-*`; `data-icon`; accessible overlays with Title; `Skeleton`/`Empty`/`Spinner`.
- **Table-first data + `EditableCell` (double-click inline edit); no always-on inputs.**
- No code duplication; reuse shared `PageShell`, `DataTable`, `EditableCell`, `Form`, wrappers.
- Keep `@ui-sdk/react` only inside `src/components/wrappers` (D-05/D-09). Before using ui-sdk, follow the ui-sdk skill if installed and read `node_modules/@ui-sdk/react/docs/llms.txt`; read the component page for the component you use.
- Canonical definitions: colors/radius in `src/styles.css`; controls in `src/components/ui/*` +
  wrappers. No page-local copies.

## After making changes, run
```
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```
**Fix all errors.** `pnpm lint` = `oxlint` with `@shadcn/lint` (six rules = error; see
`.oxlintrc.json`). Component-authoring dirs `src/components/ui/**` + `src/components/wrappers/**`
are exempt from restyle/arbitrary/raw/inline; pages and features are not.

## shadcn CLI
`pnpm dlx shadcn@latest info` · `… add <component>` · `… docs <component>`. Never `npm`. Don't
overwrite `src/styles.css` tokens. Don't re-add existing components.

## DB
`pnpm db:generate` then `pnpm db:migrate`. Schema `src/db/schema.ts`. Drizzle. 

## Design system
Reach for these when the branch fires:
- Styling a page/control → `docs/design-system.md`; UI SDK layer questions → `docs/ui-layer.md`.
- Why a rule exists, or recording a decision → `docs/DECISIONS.md`.
- Adding or importing a feature module → `src/features/README.md` (entry points are enforced by `pnpm lint:boundaries`).
- A domain term feels fuzzy or overloaded → `GLOSSARY.md`.
- A spec'd task → `docs/superpowers/`; landscape research → `docs/open-source-landscape.md`. 

## Modules (SaaS modular monolith)
`src/features/<module>` are modules, imported only through entry points (`index` pure, `functions` web adapters, `server` operations; see `src/features/README.md`). Bench owns the bench shape (tables, field contract, value parsers); Candidates owns consultant records (see `docs/modules/bench.md`). Do not import another module's internals.

## Multi-user
Teams + roles `owner | admin | member`; **owner = company creator (exactly one), admin = manager,
member = daily work**; **one Employer account type only** — `productRole` (bsr/tr legacy values) is a person's **Desk** (Bench Sales / Technical Recruiting) inside the employer, not a product, login or subscription; null = every desk. Never gate nav, landing or billing on it. Reuse
`requireOwner`/`requireAdmin`/`requireMember` + `resolveTeamScope`. Record membership, role,
ownership and token changes via `appendActivity`.
