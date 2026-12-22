/** One manual change of a shift's end date and time. Dates are ISO strings. */
export type ShiftEndsAtChange = {
  previousEndsAt: string
  newEndsAt: string
  reason: string
  editedById: string
  editedByName: string
  editedAt: string
}

function isChange(value: unknown): value is ShiftEndsAtChange {
  if (!value || typeof value !== "object") return false
  const row = value as Record<string, unknown>
  return (
    typeof row.previousEndsAt === "string" &&
    typeof row.newEndsAt === "string" &&
    typeof row.reason === "string" &&
    typeof row.editedById === "string" &&
    typeof row.editedByName === "string" &&
    typeof row.editedAt === "string"
  )
}

/** Reads the stored history. Missing or malformed values become an empty list. */
export function parseShiftEndsAtChanges(value: unknown): ShiftEndsAtChange[] {
  if (!Array.isArray(value)) return []
  return value.filter(isChange)
}
