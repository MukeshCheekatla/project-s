import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

// Guard: server-only patterns must never leak into the client bundle.
const PUBLIC_DIR = ".output/public"

const PATTERNS = [
  { label: "process.argv", regex: /process\.argv\b/ },
  { label: "process.env", regex: /process\.env\b/ },
  { label: "dotenv", regex: /\bdotenv\b/ },
  { label: '"pg" import specifier', regex: /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']pg["']/ },
]

function listAssets(dir) {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...listAssets(path))
    } else if (entry.isFile() && /\.(js|css)$/i.test(entry.name)) {
      files.push(path)
    }
  }
  return files
}

if (!existsSync(PUBLIC_DIR)) {
  console.error("check-client-bundle: " + PUBLIC_DIR + " not found - run the build first (pnpm build:app)")
  process.exit(1)
}

const files = listAssets(PUBLIC_DIR)
const hits = []

for (const file of files) {
  const content = readFileSync(file, "utf8")
  for (const { label, regex } of PATTERNS) {
    if (regex.test(content)) hits.push(file + ": " + label)
  }
}

if (hits.length > 0) {
  console.error("check-client-bundle: server-only pattern(s) found in the client bundle:")
  for (const hit of hits) console.error("  " + hit)
  process.exit(1)
}

console.log("check-client-bundle: clean - scanned " + files.length + " .js/.css file(s) in " + PUBLIC_DIR + ", no server-only patterns found")
