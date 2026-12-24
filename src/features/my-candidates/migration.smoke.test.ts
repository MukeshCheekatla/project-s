import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { previewConsultantWorkbook } from "@/features/candidates/server"
import { db } from "@/db"
import { team } from "@/db/schema"

import { classifyTabs } from "./tab-classifier"

const WORKBOOK = "C:/Users/krish/AppData/Local/Temp/opencode/mess-workbook.xlsx"

describe.skipIf(process.env.MIGRATION_SMOKE !== "1")("sheet migration smoke (real workbook)", () => {
  it("classifies every tab like the founder sheet", async () => {
    const [teamRow] = await db.select().from(team).limit(1)
    expect(teamRow).toBeTruthy()
    const base64 = readFileSync(WORKBOOK).toString("base64")
    const scope = { teamId: teamRow.id, userId: teamRow.createdById ?? "smoke", role: "owner" as const }
    const preview = await previewConsultantWorkbook(scope, base64)
    const plan = classifyTabs(preview.sheets)
    for (const tab of plan) {
      // eslint-disable-next-line no-console
      console.log(`[plan] ${tab.name} -> ${tab.destination} (${tab.confidence}) rows=${tab.rowCount} :: ${tab.reason}`)
    }
    const byName = new Map(plan.map((t) => [t.name, t]))
    expect(byName.get("Active Bench list")?.destination).toBe("bench")
    expect(byName.get("Nov Submissions-2026")?.destination).toBe("submissions")
    expect(byName.get("OCT Submissions-2026")?.destination).toBe("submissions")
    expect(byName.get("out side submission")?.destination).toBe("submissions")
    expect(byName.get("NOV Interviews- 2026")?.destination).toBe("skip")
    expect(byName.get("Sheet14")?.destination).toBe("skip")
    expect(byName.get("Pivot Table 1")?.destination).toBe("skip")
  })
})
