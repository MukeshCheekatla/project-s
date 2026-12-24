import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Test config without the TanStack Start/Nitro plugins from vite.config.ts,
// so unit tests boot neither SSR nor a dev server.
const exclude = ['**/node_modules/**', '**/dist/**', '**/.reference/**', '**/dump/**']

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    exclude,
    // Unit tests need no database. Integration tests write real rows and run
    // against one shared PostgreSQL, so they stay sequential.
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts', 'workers/**/*.test.ts'],
          exclude: [...exclude, 'src/**/*.integration.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['src/**/*.integration.test.ts'],
          sequence: { concurrent: false },
          // Real PostgreSQL round-trips can exceed vitest's 5 s default under load.
          testTimeout: 30000,
        },
      },
    ],
  },
})
