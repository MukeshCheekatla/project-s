import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'

// Single app build: TanStack Start serves UI (src/routes), server functions
// (src/features/*/functions.ts) and API routes (src/routes/api/*) from src/.
// The MCP backend bundle is built separately by vite.mcp.config.ts until the
// MCP transport moves to the web-standard fetch entry (src/server.ts).
export default defineConfig({
  server: {
    port: 3000,
    strictPort: true,
    watch: {
      // dump/ holds a multi-GB imported dataset inside the repo; watching it
      // triggers constant full-reload HMR storms in the browser.
      ignored: ['**/dump/**'],
    },
  },
  resolve: {
    tsconfigPaths: true,
    dedupe: ['react', 'react-dom'],
  },
  // Pre-bundle every client dependency once at startup. With lazy discovery
  // Vite 8 re-optimizes mid-load, so one page gets two ?v= generations of
  // React -> duplicate React -> hydration crash -> every Link click falls
  // back to a full page reload and dropdowns die. noDiscovery also keeps
  // server-only packages (pg, drizzle-orm, dotenv/config) out of the
  // browser optimizer, where dotenv/config crashes on process.argv.
  optimizeDeps: {
    noDiscovery: true,
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      '@tanstack/react-router',
      '@tanstack/react-query',
      '@tanstack/react-table',
      '@ui-sdk/react/alert-dialog',
      '@ui-sdk/react/button',
      '@ui-sdk/react/checkbox',
      '@ui-sdk/react/combobox',
      '@ui-sdk/react/command',
      '@ui-sdk/react/dialog',
      '@ui-sdk/react/drawer',
      '@ui-sdk/react/field',
      '@ui-sdk/react/file-input',
      '@ui-sdk/react/hover-card',
      '@ui-sdk/react/input',
      '@ui-sdk/react/label',
      '@ui-sdk/react/menu',
      '@ui-sdk/react/pagination',
      '@ui-sdk/react/password-input',
      'better-auth/react',
      '@ui-sdk/react/select',
      '@ui-sdk/react/separator',
      '@ui-sdk/react/tabs',
      '@ui-sdk/react/textarea',
      '@ui-sdk/react/toast',
      '@ui-sdk/react/tooltip',
      'lucide-react',
      'class-variance-authority',
      'clsx',
      'tailwind-merge',
      'zod',
      'xlsx',
    ],
  },
  plugins: [
    tanstackStart(),
    // Same security headers as vite.cloudflare.config.ts (see there for
    // the CSP rationale) — keep in sync, plus public/_headers.
    nitro({
      routeRules: {
        '/**': {
          headers: {
            'Content-Security-Policy':
              "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws://localhost:* wss://localhost:*; worker-src 'self'; manifest-src 'self'; media-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-src 'none'; frame-ancestors 'none'",
            'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'strict-origin-when-cross-origin',
            'X-Frame-Options': 'DENY',
            'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
          },
        },
      },
    }),
    viteReact(),
    tailwindcss(),
  ],
})
