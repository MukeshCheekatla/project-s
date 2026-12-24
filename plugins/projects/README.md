# Project S plugin

A ChatGPT + Codex plugin package for the Project S staffing MCP server:
skills for the workflows the model should follow, plus the remote MCP server
that provides live data and controlled actions. Full page-by-page audit:
`docs/openai-plugins-audit.md`. Auth/deployment model: `docs/mcp-product.md`.

## Formats in this folder

| File | Format | Use |
| --- | --- | --- |
| `plugin.json` + `mcp.json` | Agent Plugins (portable) | Directory submission ZIP (root manifest + portable MCP config) |
| `.codex-plugin/plugin.json` + `.mcp.json` | Codex compatibility | Local Codex/ChatGPT desktop install via the repo marketplace |
| `skills/` | 4 skills | `get-started`, `compliant-submission`, `bench-shortlist`, `provenance-audit` |
| `assets/` | PNG icons (512×512) | Listing logo/composer icons (light + dark) |

Both manifests carry the same interface, review test cases (5 positive,
3 negative) and release notes under `extensions.com.openai`. The portable
`mcp.json` declares the deployed HTTPS endpoint with OAuth
(`client.mode: "cimd"`, base scopes `projects.read`/`projects.write`);
the local `.mcp.json` points at `http://localhost:3002/mcp` for development.
**Replace `https://example.com/mcp` with the real deployment in both formats
before submitting — never submit a localhost or placeholder endpoint.**
Never put secrets in a manifest: the submission portal rejects
`clientSecret` and nonempty server headers; OAuth client secrets go in
the portal connection flow.

## Run locally

```bash
pnpm build
MCP_HTTP_PORT=3002 pnpm start:mcp
```

Then install the plugin from the repo marketplace (`.agents/plugins/marketplace.json`):

```bash
codex plugin marketplace add ./
```

Restart the ChatGPT desktop app, open the Plugins Directory, choose the
Project S source, and install. For stdio clients (OpenCode/Claude), use
`pnpm start:mcp:stdio` with `MCP_AUTH_TOKEN` set, or point the client at
`/mcp` with a per-company bearer token from `pnpm mcp:token`.

Authentication is a per-company bearer token locally; ChatGPT's public
connector flow requires OAuth 2.1 from an external authorization server
(Project S verifies those JWTs; it does not issue them). See
`docs/mcp-product.md` before submitting.
