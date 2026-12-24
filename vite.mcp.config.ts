import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// Backend-only build: no web entry. Keep dependencies external so the output
// runs under Node 24 with the installed SDK/Drizzle/pg versions.
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    target: 'node24',
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: {
        server: fileURLToPath(new URL('./src/mcp/stdio.ts', import.meta.url)),
        http: fileURLToPath(new URL('./src/mcp/http.ts', import.meta.url)),
        token: fileURLToPath(new URL('./src/mcp/token-cli.ts', import.meta.url)),
        public: fileURLToPath(new URL('./src/api/public.ts', import.meta.url)),
      },
      formats: ['es'],
      fileName: (_format, entryName) =>
        entryName === 'server'
          ? 'mcp/server.js'
          : entryName === 'http'
            ? 'mcp/http.js'
            : entryName === 'token'
              ? 'mcp/token-cli.js'
              : 'api/public.js',
    },
    rollupOptions: {
      external: [
        /^node:/,
        /^@modelcontextprotocol\//,
        'postgres',
        'drizzle-orm',
        /^drizzle-orm\//,
        'pg',
        'zod',
        /^dotenv(\/|$)/,
      ],
    },
  },
})
