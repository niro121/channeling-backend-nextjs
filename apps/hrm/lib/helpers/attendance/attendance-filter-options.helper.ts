/**
 * Shared attendance filter option helpers — mirror Roster & Shifts
 * `mergeMasterWithLegacy` so Combobox/Selector show master names, not ObjectIds.
 */

export type AttendanceFilterOption = {
  id: string;
  name: string;
};

export function uniqueStrings(
  values: Array<string | null | undefined>
): string[] {
  return [
    ...new Set(values.map((v) => v?.trim()).filter(Boolean) as string[])
  ].sort((a, b) => a.localeCompare(b));
}

/** Mongo ObjectId hex (24 chars) — used to detect unresolved id leaks in dropdowns. */
export function isMongoObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value.trim());
}

export function partitionLegacyFilterValues(
  values: Array<string | null | undefined>
): { objectIds: string[]; labels: string[] } {
  const objectIds: string[] = [];
  const labels: string[] = [];
  for (const value of uniqueStrings(values)) {
    if (isMongoObjectId(value)) objectIds.push(value);
    else labels.push(value);
  }
  return { objectIds, labels };
}

type MergeOptions = {
  /**
   * When false (default), legacy values that look like ObjectIds and are not in
   * `master` are dropped instead of shown as raw ids.
   */
  keepUnresolvedObjectIds?: boolean;
};

/** Prefer master `{ id, name }`; keep unmatched human-readable legacy strings. */
export function mergeMasterWithLegacy(
  master: AttendanceFilterOption[],
  legacyValues: Array<string | null | undefined>,
  options: MergeOptions = {}
): AttendanceFilterOption[] {
  const keepUnresolvedObjectIds = options.keepUnresolvedObjectIds === true;
  const byId = new Map<string, AttendanceFilterOption>();
  for (const row of master) {
    const id = row.id.trim();
    if (!id) continue;
    byId.set(id, { id, name: row.name });
  }
  for (const raw of legacyValues) {
    const id = (raw ?? '').trim();
    if (!id || byId.has(id)) continue;
    // Legacy may already be a display name — also skip if another master has that name.
    const matchedByName = [...byId.values()].find(
      (opt) => opt.name.trim().toLowerCase() === id.toLowerCase()
    );
    if (matchedByName) continue;
    if (!keepUnresolvedObjectIds && isMongoObjectId(id)) {
      // Orphan ObjectId with no master label — hide from the dropdown.
      continue;
    }
    byId.set(id, { id, name: id });
  }
  return [...byId.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
}

/** Match stored id-or-name against a selected filter value (id preferred). */
export function matchesOrgFilter(
  stored: string | null | undefined,
  filterValue: string,
  nameById: Map<string, string>
): boolean {
  const value = (stored ?? '').trim();
  if (!value) return false;
  if (value === filterValue) return true;
  const filterName = nameById.get(filterValue)?.trim();
  if (filterName && value === filterName) return true;
  return false;
}

export function nameByIdFromOptions(
  options: AttendanceFilterOption[]
): Map<string, string> {
  return new Map(options.map((row) => [row.id, row.name]));
}

/** Prisma `OR` for a string field that may store master id or legacy name. */
export function orgFieldFilterOr(
  field: string,
  filterValue: string,
  nameById: Map<string, string>
): Record<string, unknown> | null {
  const value = filterValue.trim();
  if (!value || value === '__all__') return null;
  const name = nameById.get(value)?.trim();
  if (name && name !== value) {
    return { OR: [{ [field]: value }, { [field]: name }] };
  }
  return { [field]: value };
}
