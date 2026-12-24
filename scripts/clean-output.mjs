import { rmSync } from "node:fs"

// Nitro's incremental build can leave a stale preset/entry in .output when
// switching between the Node and Cloudflare configs. Always start clean.
rmSync(".output", { recursive: true, force: true })
