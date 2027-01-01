/**
 * Reads Altrumo's package list, then the packages sold, month by month (newest first), auditing each month.
 * Safe to stop and run again: it carries on with what is missing.
 *   NODE_OPTIONS=--conditions=react-server npx tsx scripts/import-packages.ts [months, default 24]
 * Uses MANAGEMENT_DATABASE_URL and ALTRUMO_* from the environment.
 */
import { MONTHS_BACK, withAltrumo } from '../lib/collection-reports/sync';
import { packageReports, readPackageList } from '../lib/packages/sync';

const months = Number(process.argv[2] ?? MONTHS_BACK);
const stamp = (m: string) => console.log(new Date().toISOString().slice(11, 19), m);

withAltrumo(async (s) => {
  await readPackageList(s);
  await s.catchUp(months, undefined, packageReports(s));
}, stamp)
  .then((ran) => {
    stamp(ran ? 'Finished' : 'Not started: another reader is running, or sign-in was refused in the last day');
    process.exit(ran ? 0 : 1);
  })
  .catch((e) => {
    stamp(`Stopped: ${e.message}`);
    process.exit(1);
  });
