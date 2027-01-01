/** Runs the alert checks now, as the nightly job does. Usage: NODE_OPTIONS=--conditions=react-server npx tsx --env-file=.env scripts/run-alerts.ts */
import { getAlerts, runAlerts } from '../lib/alerts/engine';

async function main() {
  if (!(await runAlerts('wellness'))) throw new Error('Too few days in a row are in, so nothing was checked');
  const { checkedTo, alerts } = await getAlerts('wellness');
  console.log(`Checked to ${checkedTo}: ${alerts.length} alerts`);
  for (const a of alerts) console.log(`${a.level.padEnd(6)} ${a.check.padEnd(12)} ${a.status.padEnd(6)} ${a.name} | since ${a.since} | ${a.text}${a.hint ? ` | ${a.hint}` : ''}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
