/**
 * Server-only loader for the stored timeframe policy.
 * Keep Prisma here so `timeframe-policy.helper.ts` stays client-safe.
 */

import prisma from '@/lib/prisma';
import {
  CODE_DEFAULT_TIMEFRAME_SETTINGS,
  type TimeframeSettings
} from '@/lib/helpers/timeframe-policy/timeframe-policy.helper';
import { TIMEFRAME_POLICY_SINGLETON_KEY } from '@/types/timeframe-policy';

const CACHE_TTL_MS = 60_000;

let settingsCache: {
  settings: TimeframeSettings;
  expiresAt: number;
} | null = null;

export function invalidateTimeframePolicyCache(): void {
  settingsCache = null;
}

/**
 * Load the singleton from the DB (or code defaults) and refresh the short cache.
 * Pass the returned object into sync helpers on the same request.
 */
export async function getActiveTimeframeSettings(): Promise<TimeframeSettings> {
  if (settingsCache && settingsCache.expiresAt > Date.now()) {
    return settingsCache.settings;
  }

  try {
    const row = await prisma.hrmTimeframePolicy.findUnique({
      where: { key: TIMEFRAME_POLICY_SINGLETON_KEY },
      select: {
        rosterDayStartMinutes: true,
        minRestMinutes: true
      }
    });

    const settings: TimeframeSettings = row
      ? {
          rosterDayStartMinutes: row.rosterDayStartMinutes,
          minRestMinutes: row.minRestMinutes
        }
      : CODE_DEFAULT_TIMEFRAME_SETTINGS;

    settingsCache = {
      settings,
      expiresAt: Date.now() + CACHE_TTL_MS
    };
    return settings;
  } catch (error) {
    console.error('getActiveTimeframeSettings error:', error);
    return CODE_DEFAULT_TIMEFRAME_SETTINGS;
  }
}
