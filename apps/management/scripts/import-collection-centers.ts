/**
 * Reads collection centre figures from Altrumo month by month (newest first), auditing each month against
 * Altrumo's full-month report. Safe to stop and run again: it carries on with what is missing.
 *   NODE_OPTIONS=--conditions=react-server npx tsx scripts/import-collection-centers.ts [months, default 24]
 * Uses MANAGEMENT_DATABASE_URL and ALTRUMO_* from the environment.
 */
import { MONTHS_BACK, withAltrumo } from '../lib/collection-reports/sync';

const months = Number(process.argv[2] ?? MONTHS_BACK);
const stamp = (m: string) => console.log(new Date().toISOString().slice(11, 19), m);

withAltrumo((s) => s.catchUp(months), stamp)
  .then((ran) => {
    stamp(ran ? 'Finished' : 'Not started: another reader is running, or sign-in was refused in the last day');
    process.exit(ran ? 0 : 1);
  })
  .catch((e) => {
    stamp(`Stopped: ${e.message}`);
    process.exit(1);
  });
