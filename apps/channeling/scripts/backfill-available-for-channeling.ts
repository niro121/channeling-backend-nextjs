/**
 * Set Doctor.availableForChanneling to true where the field is missing.
 * Explicit false is left unchanged, so DPAY-only doctors stay hidden from
 * /channel-booking after someone turns the tick off.
 *
 * Safe to re-run. The app already treats a missing value as available;
 * this writes the default onto existing records.
 *
 * Usage (from apps/channeling):
 *   Dry run (default):
 *     npx tsx scripts/backfill-available-for-channeling.ts
 *
 *   Apply:
 *     npx tsx scripts/backfill-available-for-channeling.ts --apply
 */

import "dotenv/config"
import prisma from "@/lib/prisma"
import type { Prisma } from "@prisma/client"

const COLLECTION = "Doctor"

type CliArgs = { apply: boolean }

function printUsage(): void {
  console.log(`Usage:
  npx tsx scripts/backfill-available-for-channeling.ts [--apply]

  Without --apply, only reports doctors missing availableForChanneling.
  Apply sets those doctors to true. Doctors already set to false stay false.`)
}

function parseArgs(argv: string[]): CliArgs {
  let apply = false

  for (const arg of argv) {
    if (arg === "--apply") {
      apply = true
      continue
    }
    if (arg === "--help" || arg === "-h") {
      printUsage()
      process.exit(0)
    }
    throw new Error(`Unknown argument "${arg}".`)
  }

  return { apply }
}

function modifiedCount(result: unknown): number {
  if (!result || typeof result !== "object") return 0
  const row = result as { nModified?: number; n?: number }
  return Number(row.nModified ?? row.n ?? 0)
}

async function countDocs(query: Prisma.InputJsonObject): Promise<number> {
  const counted = await prisma.$runCommandRaw({
    count: COLLECTION,
    query,
  })
  return Number((counted as { n?: number })?.n ?? 0)
}

async function main() {
  const { apply } = parseArgs(process.argv.slice(2))
  console.log(
    apply
      ? "Applying available-for-channeling backfill…"
      : "Dry run (pass --apply to write)"
  )

  const total = await countDocs({})
  const missing = await countDocs({
    availableForChanneling: { $exists: false },
  })
  const alreadyTrue = await countDocs({ availableForChanneling: true })
  const alreadyFalse = await countDocs({ availableForChanneling: false })

  console.log(`  doctors: ${total}`)
  console.log(`  missing availableForChanneling: ${missing} (set true)`)
  console.log(`  already true: ${alreadyTrue}`)
  console.log(`  already false: ${alreadyFalse} (left unchanged)`)

  if (!apply) {
    console.log("Dry run complete. No documents written.")
    return
  }

  const result = await prisma.$runCommandRaw({
    update: COLLECTION,
    updates: [
      {
        q: { availableForChanneling: { $exists: false } },
        u: { $set: { availableForChanneling: true } },
        multi: true,
      },
    ],
  })
  console.log(`  defaulted missing flag: updated ${modifiedCount(result)}`)
  console.log("Done.")
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
