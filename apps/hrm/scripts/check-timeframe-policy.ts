/**
 * Service-free smoke check (avoids importing 'use server' modules via tsx).
 * Run: npx tsx scripts/check-timeframe-policy.ts
 */
import prisma from '../lib/prisma';
import {
  getActiveTimeframeSettings,
  invalidateTimeframePolicyCache
} from '../lib/helpers/timeframe-policy/timeframe-policy-store.helper';
import { explainShiftTypeWindow } from '../lib/helpers/timeframe-policy/timeframe-policy.helper';
import {
  TIMEFRAME_POLICY_SINGLETON_KEY,
  minutesToHhMm
} from '../types/timeframe-policy';

async function main() {
  invalidateTimeframePolicyCache();
  const existing = await prisma.hrmTimeframePolicy.findUnique({
    where: { key: TIMEFRAME_POLICY_SINGLETON_KEY }
  });
  const current = existing?.rosterDayStartMinutes ?? 7 * 60;
  const rest = existing?.minRestMinutes ?? 0;
  console.log(
    'GET ok',
    existing ? 'stored' : 'default',
    minutesToHhMm(current),
    'rest',
    rest
  );

  const windowOk = explainShiftTypeWindow('07:00', '15:00', {
    rosterDayStartMinutes: current,
    minRestMinutes: rest
  }).ok;
  if (!windowOk) throw new Error('07:00-15:00 should fit active roster day');
  console.log('WINDOW ok for 07:00-15:00 under active start');

  const tempRest = rest === 0 ? 1 : 0;
  const record = existing
    ? await prisma.hrmTimeframePolicy.update({
        where: { id: existing.id },
        data: {
          minRestMinutes: tempRest,
          lastChangeReason: 'Automated check: temporary rest flip'
        }
      })
    : await prisma.hrmTimeframePolicy.create({
        data: {
          key: TIMEFRAME_POLICY_SINGLETON_KEY,
          rosterDayStartMinutes: current,
          minRestMinutes: tempRest,
          lastChangeReason: 'Automated check: temporary rest flip'
        }
      });

  await prisma.hrmTimeframePolicyChange.create({
    data: {
      policyId: record.id,
      before: {
        rosterDayStartMinutes: current,
        minRestMinutes: rest,
        timezone: 'Asia/Colombo',
        attributionRule: 'shift_start',
        effectiveFrom: existing?.effectiveFrom?.toISOString() ?? null
      },
      after: {
        rosterDayStartMinutes: current,
        minRestMinutes: tempRest,
        timezone: 'Asia/Colombo',
        attributionRule: 'shift_start',
        effectiveFrom: existing?.effectiveFrom?.toISOString() ?? null
      },
      changeReason: 'Automated check: temporary rest flip'
    }
  });
  console.log('SAVE1 ok', record.minRestMinutes);

  invalidateTimeframePolicyCache();
  const active = await getActiveTimeframeSettings();
  if (active.minRestMinutes !== tempRest) {
    throw new Error(
      `active rest ${active.minRestMinutes} != saved ${tempRest}`
    );
  }
  console.log('ACTIVE ok', active);

  await prisma.hrmTimeframePolicy.update({
    where: { id: record.id },
    data: {
      minRestMinutes: rest,
      lastChangeReason: 'Automated check: restore previous rest'
    }
  });
  await prisma.hrmTimeframePolicyChange.create({
    data: {
      policyId: record.id,
      before: {
        rosterDayStartMinutes: current,
        minRestMinutes: tempRest,
        timezone: 'Asia/Colombo',
        attributionRule: 'shift_start',
        effectiveFrom: null
      },
      after: {
        rosterDayStartMinutes: current,
        minRestMinutes: rest,
        timezone: 'Asia/Colombo',
        attributionRule: 'shift_start',
        effectiveFrom: null
      },
      changeReason: 'Automated check: restore previous rest'
    }
  });
  console.log('SAVE2 restore ok', rest);

  const hist = await prisma.hrmTimeframePolicyChange.findMany({
    where: { policyId: record.id },
    orderBy: { createdAt: 'desc' },
    take: 5
  });
  console.log('HISTORY ok', hist.length, hist[0]?.changeReason);

  invalidateTimeframePolicyCache();
  console.log('CHECK_PASSED');
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
