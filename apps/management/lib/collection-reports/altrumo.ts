import 'server-only';

/**
 * Reads Altrumo's "Collection Center Wise Summary Report" the way its own page does: sign in, ask for the
 * report as HTML, sign out. Read only. Altrumo has no API for this, so everything it sends is checked and
 * anything unexpected is an error, never a guess.
 */
export type CenterFigures = { code: string; name: string; count: number; hospitalFee: number; centerFee: number; net: number };
export type Report = { centers: CenterFigures[]; count: number; hospitalFee: number; centerFee: number; net: number };

/** Altrumo said no to the user name or password. Trying again could lock the account. */
export class LoginRefusedError extends Error {}

const TITLE = 'Collection Center Wise Summary Report';
const COLUMNS = ['S.No', 'CC Code', 'CC Name', 'Count', 'Hos Fee', 'CC Fee', 'Staff', 'Net Total'];
const PAGE = '/reports/his/collectionCentreWiseTotalReport.jsf';
const TIMEOUT_MS = 90_000;

export const money = (n: number) => Math.round(n * 100) / 100;
/** Altrumo rounds each printed amount to the cent, so a sum of `amounts` of them can be off by half a cent each. */
export const sameMoney = (a: number, b: number, amounts: number) => Math.abs(a - b) <= 0.005 * (amounts + 1) + 1e-6;

export function decode(cell: string): string {
  return cell
    .replace(/<[^>]*>/g, '')
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex, n) => String.fromCodePoint(parseInt(n, hex ? 16 : 10)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function number(text: string): number {
  if (text === '') return 0;
  if (!/^-?[\d,]+(\.\d+)?$/.test(text)) throw new Error(`Altrumo report: "${text.slice(0, 30)}" is not a number`);
  return Number(text.replace(/,/g, ''));
}

/** Every table row of a report, as plain text cells. */
export const tableRows = (html: string) =>
  [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => decode(c[1])));

export const slashed = (day: string) => day.split('-').reverse().join('/');

export function parseReport(html: string, from: string, to: string): Report {
  if (!html.includes(TITLE)) throw new Error('Altrumo sent something other than the report');
  const rows = tableRows(html);
  const dates = rows.flat().filter((c) => /^\d{2}\/\d{2}\/\d{4}$/.test(c));
  if (dates[0] !== slashed(from) || dates[1] !== slashed(to)) throw new Error('Altrumo report is for other dates');
  const header = rows.findIndex((r) => r[0] === COLUMNS[0]);
  if (header < 0 || rows[header].join('|') !== COLUMNS.join('|')) throw new Error('Altrumo report columns have changed');

  const centers: CenterFigures[] = [];
  let printed: number[] | null = null;
  const sum = [0, 0, 0, 0, 0];
  for (const r of rows.slice(header + 1)) {
    if (r.length !== COLUMNS.length) continue;
    if (r.join('|') === COLUMNS.join('|')) continue; // repeated on a new page
    const figures = r.slice(3).map(number);
    if (r[0] === '') {
      if (printed) throw new Error('Altrumo report has more than one total');
      printed = figures;
      continue;
    }
    if (printed || Number(r[0]) !== centers.length + 1) throw new Error('Altrumo report rows are out of order');
    if (!r[1]) throw new Error('Altrumo report has a centre without a code');
    figures.forEach((n, i) => (sum[i] += n));
    // "Staff" is left out on purpose; it is still part of the net total.
    centers.push({ code: r[1], name: r[2], count: figures[0], hospitalFee: figures[1], centerFee: figures[2], net: figures[4] });
  }
  if (new Set(centers.map((c) => c.code)).size !== centers.length) throw new Error('Altrumo report lists a centre twice');
  const total = printed ?? (centers.length ? null : sum);
  if (!total || total[0] !== sum[0] || !total.every((n, i) => sameMoney(n, sum[i], centers.length))) {
    throw new Error("Altrumo report rows don't add up to its own total");
  }
  return { centers, count: sum[0], hospitalFee: money(sum[1]), centerFee: money(sum[2]), net: money(sum[4]) };
}

export type AltrumoConfig = { url: string; username: string; password: string };

export function altrumoConfig(): AltrumoConfig | null {
  const url = process.env.ALTRUMO_URL?.replace(/\/$/, '');
  const username = process.env.ALTRUMO_USERNAME;
  const password = process.env.ALTRUMO_PASSWORD;
  return url && username && password ? { url, username, password } : null;
}

export class Altrumo {
  private readonly cookies = new Map<string, string>();
  /** "Password expires in N days", when Altrumo says so. */
  passwordDays: number | null = null;

  constructor(private readonly config: AltrumoConfig) {}

  private async request(path: string, form?: Record<string, string>, timeout = TIMEOUT_MS): Promise<{ url: URL; html: string }> {
    const signal = AbortSignal.timeout(timeout);
    const home = new URL(`${this.config.url}/`);
    let url = new URL(path.replace(/^\//, ''), home);
    let body = form ? new URLSearchParams(form) : undefined;
    for (let hop = 0; hop < 8; hop++) {
      // The session only ever goes to Altrumo itself.
      if (url.origin !== home.origin) throw new Error('Altrumo redirected to another site');
      const res = await fetch(url, {
        method: body ? 'POST' : 'GET',
        body,
        redirect: 'manual',
        signal,
        cache: 'no-store',
        headers: { Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') }
      });
      for (const cookie of res.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
        if (name) this.cookies.set(name.trim(), value);
      }
      const next = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && next) {
        await res.body?.cancel();
        url = new URL(next, url);
        body = undefined;
        continue;
      }
      if (!res.ok) throw new Error(`Altrumo answered ${res.status}`);
      return { url, html: await res.text() };
    }
    throw new Error('Altrumo redirected too many times');
  }

  async signIn(): Promise<void> {
    this.cookies.clear();
    await this.request('/');
    const step = await this.request('/df/loginuser', { j_username: this.config.username });
    if (!step.html.includes('j_password')) throw new LoginRefusedError("Altrumo didn't accept the user name");
    const { html } = await this.request('/j_spring_security_check', { j_password: this.config.password });
    if (!/spring\/logout/.test(html)) throw new LoginRefusedError("Altrumo didn't accept the password");
    const days = /password expires in (\d+) day/i.exec(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '));
    this.passwordDays = days ? Number(days[1]) : null;
  }

  /** Any Altrumo report, as its HTML. */
  async birt(params: Record<string, string>, timeout?: number): Promise<string> {
    return (await this.request(`/birtreports?${new URLSearchParams({ ...params, _reportFormat: 'html' })}`, undefined, timeout)).html;
  }

  async report(from: string, to: string): Promise<Report> {
    const html = await this.birt({
      ReportFileName: 'collectionCentreWiseTotalReport.rptdesign',
      ReportName: TITLE,
      ReportPath: PAGE.slice(1),
      fromDate: slashed(from),
      toDate: slashed(to),
      branchId: '',
      Id: '',
      branchName: '-- Select --',
      agentId: '',
      agentName: ''
    });
    return parseReport(html, from, to);
  }

  async signOut(): Promise<void> {
    if (this.cookies.size) await this.request('/spring/logout').catch(() => undefined);
    this.cookies.clear();
  }
}
