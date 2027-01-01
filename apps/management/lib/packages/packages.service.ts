import 'server-only';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { groupOf, isLab, type PackageGroup } from './groups';

type SavedPackage = Awaited<ReturnType<typeof prisma.healthPackage.findMany>>[number];
export type KnownPackage = SavedPackage & {
  /** Who buys it: the saved choice, or else what its name says */
  buyer: PackageGroup | null;
  /** Has at least one lab test */
  wellness: boolean;
};

/** Every saved package, with who buys it and whether it is wellness. The same answer for Studio, the list and the report. */
export async function loadPackages(): Promise<{ byName: Map<string, KnownPackage>; labs: Set<string> }> {
  const saved = await prisma.healthPackage.findMany({ orderBy: { name: 'asc' } });
  const services = saved.flatMap((p) => p.versions.flatMap((v) => v.services));
  const labs = new Set(services.filter((s) => isLab(s.dept)).map((s) => s.code));

  // One that left Altrumo's list has no services saved with it; its sales still show what was in it.
  const unknown = saved.filter((p) => !p.versions.length).map((p) => p.name);
  const sold = unknown.length ? await prisma.packageSales.findMany({ where: { kind: 'day', packages: { some: { name: { in: unknown } } } }, select: { packages: true } }) : [];
  const soldWithLab = new Set(sold.flatMap((d) => d.packages.filter((p) => p.services.some((s) => labs.has(s.code))).map((p) => p.name)));

  const known = saved.map((p): KnownPackage => ({
    ...p,
    buyer: groupOf(p.name, p.group),
    wellness: p.versions.some((v) => v.services.some((s) => labs.has(s.code))) || (!p.versions.length && soldWithLab.has(p.name))
  }));
  return { byName: new Map(known.map((p) => [p.name, p])), labs };
}

export type PackageListRow = {
  id: string;
  name: string;
  codes: string;
  tests: number;
  others: number;
  wellness: boolean;
  buyer: PackageGroup | null;
  /** Chosen by a person rather than taken from the name */
  chosen: boolean;
  focus: boolean;
  listed: boolean;
};

export type PackageListQuery = { page?: number; limit?: number; keyword?: string; wellness?: string; buyer?: string; listed?: string; focus?: string };

export async function listPackages(query: PackageListQuery): Promise<{ data: PackageListRow[]; totalRecords: number }> {
  const page = Math.max(0, query.page || 0);
  const limit = Math.min(100, Math.max(1, query.limit || 10));
  const keyword = query.keyword?.trim().toLowerCase() ?? '';
  const { byName, labs } = await loadPackages();
  // Wellness and buyer are worked out, not saved, so they can't be filtered in the database. There are under 200.
  const rows = [...byName.values()].filter(
    (p) =>
      (!keyword || p.name.toLowerCase().includes(keyword) || p.versions.some((v) => v.code.toLowerCase().includes(keyword))) &&
      (!query.wellness || String(p.wellness) === query.wellness) &&
      (!query.buyer || (p.buyer ?? 'none') === query.buyer) &&
      (!query.focus || String(p.focus === true) === query.focus) &&
      (!query.listed || String(p.listed) === query.listed)
  );
  rows.sort((a, b) => Number(b.focus === true) - Number(a.focus === true)); // starred first, then by name
  const data = rows.slice(page * limit, (page + 1) * limit).map((p): PackageListRow => {
    const codes = new Set(p.versions.flatMap((v) => v.services.map((s) => s.code)));
    const tests = [...codes].filter((c) => labs.has(c)).length;
    return { id: p.id, name: p.name, codes: p.versions.map((v) => v.code).join(', '), tests, others: codes.size - tests, wellness: p.wellness, buyer: p.buyer, chosen: p.group !== null, focus: p.focus === true, listed: p.listed };
  });
  return { data, totalRecords: rows.length };
}

export type PackageDetail = {
  id: string;
  name: string;
  listed: boolean;
  wellness: boolean;
  group: string | null;
  focus: boolean;
  /** What the name alone says */
  fromName: PackageGroup | null;
  versions: { code: string; services: { code: string; name: string; dept: string; lab: boolean }[] }[];
};

export async function getPackage(id: string): Promise<PackageDetail | null> {
  const { byName } = await loadPackages();
  const p = [...byName.values()].find((x) => x.id === id);
  if (!p) return null;
  return {
    id: p.id,
    name: p.name,
    listed: p.listed,
    wellness: p.wellness,
    group: p.group,
    focus: p.focus === true,
    fromName: groupOf(p.name),
    versions: p.versions.map((v) => ({ code: v.code, services: v.services.map((s) => ({ ...s, lab: isLab(s.dept) })) }))
  };
}

const packageSchema = z.object({ group: z.enum(['auto', 'company', 'public'], { message: 'Choose who buys it' }), focus: z.boolean() });
export type PackageFormValues = { group: string; focus: boolean };

/** Only who buys it and the star can be changed: the name, codes and services are Altrumo's, and the next reading would put them back. */
export async function updatePackage(id: string, input: PackageFormValues) {
  const parsed = packageSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: { message: 'Validation failed', issues: parsed.error.flatten().fieldErrors as Record<string, string[] | undefined> } };
  }
  const { group, focus } = parsed.data;
  const buyer = group === 'auto' ? null : group;
  const before = await prisma.healthPackage.findUnique({ where: { id }, select: { name: true, group: true, focus: true } });
  if (!before) return { success: false as const, error: { message: 'Package not found.' } };
  await prisma.healthPackage.update({ where: { id }, data: { group: buyer, focus } });
  const changes: PackageChange[] = [];
  if (before.group !== buyer) changes.push({ change: 'buyerChanged', packageId: id, name: before.name, from: before.group ?? 'from the name', to: buyer ?? 'from the name' });
  if ((before.focus === true) !== focus) changes.push({ change: focus ? 'starred' : 'unstarred', packageId: id, name: before.name });
  return { success: true as const, data: { id }, changes };
}

/** What changed, for the activity log */
export type PackageChange = { change: 'starred' | 'unstarred' | 'buyerChanged'; packageId: string; name: string; from?: string; to?: string };

/** Null when there is no such package; no changes when it was already so. */
export async function setPackageFocus(id: string, focus: boolean): Promise<PackageChange[] | null> {
  const before = await prisma.healthPackage.findUnique({ where: { id }, select: { name: true, focus: true } });
  if (!before) return null;
  if ((before.focus === true) === focus) return [];
  await prisma.healthPackage.update({ where: { id }, data: { focus } });
  return [{ change: focus ? 'starred' : 'unstarred', packageId: id, name: before.name }];
}
