import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'

// Cloudflare Workers build of the same single app (see vite.config.ts).
// Used by build:cf / deploy:cf; the default Node config stays the local-dev
// and rollback path. Nitro preset emits the Worker bundle + public assets
// that wrangler.jsonc deploys.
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
    nitro({
      preset: 'cloudflare-module',
      // Pin the Worker entry explicitly: preset resolution can fall back to
      // the Node entry when .output is shared with the default build.
      entry: fileURLToPath(
        new URL('./node_modules/nitro/dist/presets/cloudflare/runtime/cloudflare-module.mjs', import.meta.url),
      ),
      plugins: ['./src/plugins/alert-queue.ts'],
      // Security headers on every Worker response (SSR, server routes,
      // API). wrangler.jsonc cannot express these: Workers config has no
      // header field for Worker responses, and _headers covers static
      // assets only (public/_headers). Keep this, vite.config.ts and
      // public/_headers in sync.
      // CSP: no external fonts/scripts are used (no fonts.googleapis/
      // gstatic anywhere in src/). 'unsafe-inline' on script/style is
      // required today — React 19 SSR streaming emits a small inline
      // script per Suspense boundary (on top of the inline theme script
      // in __root.tsx) and components set inline styles. A nonce
      // threaded through Start/React SSR is the follow-up; do not add a
      // sha256 hash beside 'unsafe-inline' (CSP3 browsers then ignore
      // 'unsafe-inline' and those inline scripts break).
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
