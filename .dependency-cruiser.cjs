/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment:
        'No dependency cycles between modules. The generated route tree is ' +
        'exempt: it type-imports getRouter from router.tsx by construction.',
      from: { pathNot: '^src/routeTree\\.gen\\.ts$' },
      to: { circular: true },
    },
    {
      name: 'feature-to-other-feature-entry-points-only',
      severity: 'error',
      comment:
        'A feature module may import another module only through its entry ' +
        'points (index/functions/edit-functions/server/context), never internals. ' +
        'Same-module imports and tests are unrestricted.',
      from: {
        path: '^src/features/([^/]+)/',
        pathNot: '\\.test\\.(ts|tsx)$',
      },
      to: {
        path: '^src/features/([^/]+)/.+',
        pathNot:
          '^src/features/$1/' +
          '|^src/features/[^/]+/(index|functions|edit-functions|server|context)\\.(ts|tsx)$',
      },
    },
    {
      name: 'app-to-feature-entry-points-only',
      severity: 'error',
      comment:
        'Routes, components and API adapters import feature modules only ' +
        'through entry points (index/functions/edit-functions/server/context).',
      from: {
        path: '^src/(routes|components|api)/',
      },
      to: {
        path: '^src/features/[^/]+/.+',
        pathNot:
          '^src/features/[^/]+/(index|functions|edit-functions|server|context)\\.(ts|tsx)$',
      },
    },
    {
      name: 'features-never-import-mcp',
      severity: 'error',
      comment: 'Features never import the MCP delivery layer (src/mcp).',
      from: { path: '^src/features/' },
      to: { path: '^src/mcp/' },
    },
    {
      name: 'lib-stays-infrastructure',
      severity: 'error',
      comment:
        'src/lib is infrastructure. Only lib/auth.ts (the Better Auth ' +
        'composition root) may wire feature modules.',
      from: {
        path: '^src/lib/',
        pathNot: '^src/lib/auth\\.ts$|\\.test\\.(ts|tsx)$',
      },
      to: { path: '^src/features/' },
    },
  ],
  options: {
    doNotFollow: {
      path: 'node_modules',
    },
    tsPreCompilationDeps: true,
    exclude: {
      // Deferred bench-sales code (D-15) and the generated route tree
      // (it type-imports router.tsx by construction) are not cruised.
      path: '^src/features/bench-sales/deferred/|^src/routeTree\\.gen\\.ts$',
    },
  },
}
