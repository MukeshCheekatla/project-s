# Features — entry points

Each module in this folder is a deep module: a lot of behaviour behind a small interface.
Import a module only through its entry points (root files). Everything else is internal
implementation and may change freely.

## Entry points

| File | Who imports it | Contents |
|---|---|---|
| index.ts | Anyone | Pure interface: domain types, pure helpers, contracts. Client-safe. |
| functions.ts | Routes | Web adapters: Zod-validated server functions. The only TanStack surface. |
| edit-functions.ts | Routes | Candidate edit/delete adapters (candidates module only). |
| server.ts | MCP, lib, other modules (server code) | Module operations. Never imported by client code. |
| context.ts | Feature functions modules | Session context (teams module only). |

Keep entry points small and specific. A server.ts that re-exports the whole implementation
is acceptable as the operations seam; do not funnel pure helpers and server functions through
one barrel index — that pulls server code into bundles that only wanted a pure helper.

## The gate

pnpm lint:boundaries (dependency-cruiser, .dependency-cruiser.cjs) enforces:

- No dependency cycles (error).
- App code and other modules import only entry points, never internals (error).
- Features never import the MCP delivery layer (error).
- src/lib stays infrastructure; only lib/auth.ts (the Better Auth composition root) may wire features (error).

Deferred bench-sales campaign code (bench-sales/deferred/) is excluded from the gate until
it is re-registered (see D-15 in docs/DECISIONS.md).
