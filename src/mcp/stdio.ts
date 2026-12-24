import { serveStdio } from '@modelcontextprotocol/server/stdio'

import { createMcpServer } from './server'

/**
 * Stdio entrypoint (bundled to dist/mcp/server.js).
 *
 * A dedicated entry, not server.ts's argv guard: in the Vite lib build the
 * guard's import.meta.url is the shared chunk while argv[1] is this entry
 * file, so the guard never fires once bundled. This module sits at the
 * entry itself, so serveStdio runs unconditionally on process start.
 * The token arrives in MCP_AUTH_TOKEN / MCP_AUTHORIZATION.
 */
await serveStdio(createMcpServer)
