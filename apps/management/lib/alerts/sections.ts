import 'server-only';
import type { AlertSection } from '@/types/alerts';
import { loadCentreDays, type CentreDays } from './centre-days';
import type { Check } from './check';
import { goneQuiet } from './checks/gone-quiet';
import { sharpDrop } from './checks/sharp-drop';
import { unusualJump } from './checks/unusual-jump';

/** The privilege, from channeling's /api/management/me, that opens each section and its alerts. */
export const SECTION_ACCESS = { wellness: 'collectionCentres' } as const satisfies Record<AlertSection, string>;

export type Section<Data> = { load(): Promise<Data | null>; asOf(data: Data): string; checks: Check<Data>[] };

const wellness: Section<CentreDays> = { load: () => loadCentreDays(), asOf: (d) => d.days[d.days.length - 1], checks: [goneQuiet, sharpDrop, unusualJump] };

export const SECTIONS = { wellness };
export const isSection = (v: unknown): v is AlertSection => typeof v === 'string' && Object.hasOwn(SECTIONS, v);
