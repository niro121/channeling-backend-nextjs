/** Alerts found by the nightly checks. Ayu Studio mirrors these shapes (studio/src/shared/alerts.ts). */
export type AlertSection = 'wellness';
export type AlertStatus = 'open' | 'called' | 'known';
/** `long`: going on for so long that it is hardly news */
export type AlertLevel = 'urgent' | 'normal' | 'long';

export type StudioAlert = {
  id: string;
  check: string;
  /** What it is about, such as a centre's code */
  subject: string;
  name: string;
  since: string;
  level: AlertLevel;
  text: string;
  /** Something that may explain it */
  hint: string | null;
  /** Rupees a week that it is about */
  perWeek: number;
  /** Net total per week, oldest first; `from` is the first day */
  weeks: { from: string; net: number }[];
  status: AlertStatus;
  reason: string | null;
  note: string | null;
  handledBy: string | null;
  handledAt: string | null;
};

export type AlertsData = {
  /** Last day the checks looked at; null before the first run */
  checkedTo: string | null;
  checks: { id: string; title: string; rule: string; amount: string; reasons: string[] }[];
  alerts: StudioAlert[];
};

export type AlertHandling = { status: AlertStatus; reason: string | null; note: string | null };
