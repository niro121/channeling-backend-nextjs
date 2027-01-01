import 'server-only';
import { money, slashed, tableRows, type Altrumo } from '@/lib/collection-reports/altrumo';

/**
 * Reads Altrumo's "Services Inside Package" and "Package Component Master" reports.
 * The first has one row per service, with the patient on every row. Rows are added up here and dropped:
 * no patient, MRN or invoice number leaves this file, not even in an error message.
 */
export type PackageService = { code: string; name: string; count: number; amount: number };
export type PackageFigures = { name: string; sold: number; credit: number; income: number; listValue: number; incomplete: number; cancelled: number; services: PackageService[] };
export type PackageReport = { packages: PackageFigures[]; sold: number; income: number; listValue: number };
/** `versions`: usually one. Altrumo can have the same name under several codes, and its sales don't say which was sold. */
export type ListedPackage = { name: string; versions: { code: string; services: { code: string; name: string; dept: string }[] }[] };
/** How many services a package has, in each of its versions */
export type Sizes = ReadonlyMap<string, readonly number[]>;

/** Ruhunu Hospital, the only branch that sells packages. Altrumo needs one branch. */
const BRANCH = { id: '2', name: 'Ruhunu Hospital' };
/** A month with a big company camp is a long report. */
const TIMEOUT_MS = 240_000;

const SALES_COLUMNS =
  'MRN|Patient Name|Invoice No.|Invoice Amount|Invoice Date|Approved Date|Service Code|Service Name|Service Order Date|Package Name|Package Order Date|Service Processed Date|Quantity|Unit Rate|Professional fee|Total Amount|Admission Date|Discharge Date and Time|Visit Type|Visit No|Sponsor|Plan Name|Ref Dept|Ref Dr|Rendering Dept|Rendering Dr|Invoice Status|Charge Class|Store|Package Net. Amount|Bed No|Invoice Type'.split('|');
const LIST_COLUMNS = 'Package Code|Package Name|Componet Group|Service Code|Service Name|Service Type|Billing Group|Is Auto Allocation|Amount Limit|Qty Limit|Is Excluded|Ex Emption'.split('|');
const at = (name: string) => SALES_COLUMNS.indexOf(name);
const [MRN, INVOICE, SERVICE_CODE, SERVICE, PACKAGE, ORDERED, QUANTITY, TOTAL, STATUS, PRICE, PAID_BY] = [
  'MRN', 'Invoice No.', 'Service Code', 'Service Name', 'Package Name', 'Package Order Date', 'Quantity', 'Total Amount', 'Invoice Status', 'Package Net. Amount', 'Invoice Type'
].map(at);

function number(text: string, column: string): number {
  if (!/^-?[\d,]+(\.\d+)?$/.test(text)) throw new Error(`Altrumo package report: "${column}" is not a number`);
  return Number(text.replace(/,/g, ''));
}

const isBlank = (row: string[]) => row.every((c) => c === '');
const push = <T>(map: Map<string, T[]>, key: string, value: T) => void (map.get(key)?.push(value) ?? map.set(key, [value]));

/**
 * One sale is one patient's order of a package. Altrumo can split it over two invoices (11 services on one, the
 * 12th on another), each showing the full package price, so parts that share no service are put back together.
 */
function sales(rows: string[][]): string[][][] {
  const orders = new Map<string, string[][]>();
  for (const r of rows) push(orders, JSON.stringify([r[MRN], r[PACKAGE], r[ORDERED].slice(0, 10), r[INVOICE], r[ORDERED]]), r);
  const sameDay = new Map<string, string[][][]>();
  for (const [key, part] of orders) push(sameDay, JSON.stringify(JSON.parse(key).slice(0, 3)), part);
  return [...sameDay.values()].flatMap((parts) => {
    const whole: string[][][] = [];
    for (const part of parts.sort((a, b) => b.length - a.length)) {
      const rest = whole.find((w) => w[0][PRICE] === part[0][PRICE] && w[0][STATUS] === part[0][STATUS] && !w.some((r) => part.some((p) => p[SERVICE_CODE] === r[SERVICE_CODE])));
      if (rest) rest.push(...part);
      else whole.push([...part]);
    }
    return whole;
  });
}

export function parsePackageSales(html: string, from: string, to: string, sizes: Sizes): PackageReport {
  const all = tableRows(html);
  const criterion = (name: string) => all.find((r) => r[0] === name)?.[1];
  if (!/service inside package/i.test(html)) throw new Error('Altrumo sent something other than the package report');
  if (criterion('Package Order From Date') !== slashed(from) || criterion('Package Order To Date') !== slashed(to)) throw new Error('Altrumo package report is for other dates');
  const header = all.findIndex((r) => r[0] === 'MRN');
  if (header < 0 || all[header].join('|') !== SALES_COLUMNS.join('|')) throw new Error('Altrumo package report columns have changed');

  const rows = all.slice(header + 1).filter((r) => r.length === SALES_COLUMNS.length && r[0] !== 'MRN' && !isBlank(r));
  if (rows.some((r) => [MRN, INVOICE, SERVICE_CODE, PACKAGE, ORDERED, STATUS].some((i) => !r[i]))) throw new Error('Altrumo package report has a row with something missing');

  const found = new Map<string, PackageFigures & { byService: Map<string, PackageService> }>();
  for (const sale of sales(rows)) {
    const [first] = sale;
    const name = first[PACKAGE];
    let p = found.get(name);
    if (!p) found.set(name, (p = { name, sold: 0, credit: 0, income: 0, listValue: 0, incomplete: 0, cancelled: 0, services: [], byService: new Map() }));
    if (sale.some((r) => r[PRICE] !== first[PRICE])) throw new Error('Altrumo package report shows two prices for one sale');
    if (/cancel|refund|reject/i.test(first[STATUS])) {
      p.cancelled++;
      continue;
    }
    p.sold++;
    if (first[PAID_BY] === 'CREDIT') p.credit++;
    // The price is repeated on every row of the sale.
    p.income += number(first[PRICE], 'Package Net. Amount');
    if (sizes.get(name)?.includes(sale.length) === false) p.incomplete++;
    for (const r of sale) {
      const amount = number(r[TOTAL], 'Total Amount');
      let s = p.byService.get(r[SERVICE_CODE]);
      if (!s) p.byService.set(r[SERVICE_CODE], (s = { code: r[SERVICE_CODE], name: r[SERVICE], count: 0, amount: 0 }));
      s.count += number(r[QUANTITY], 'Quantity');
      s.amount += amount;
      p.listValue += amount;
    }
  }
  const packages = [...found.values()]
    .map(({ byService, ...p }) => ({
      ...p,
      income: money(p.income),
      listValue: money(p.listValue),
      services: [...byService.values()].map((s) => ({ ...s, amount: money(s.amount) })).sort((a, b) => a.code.localeCompare(b.code))
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const total = (key: 'sold' | 'income' | 'listValue') => money(packages.reduce((t, p) => t + p[key], 0));
  return { packages, sold: total('sold'), income: total('income'), listValue: total('listValue') };
}

export function parsePackageList(html: string): ListedPackage[] {
  const all = tableRows(html);
  const header = all.findIndex((r) => r[0] === LIST_COLUMNS[0]);
  if (header < 0 || all[header].join('|') !== LIST_COLUMNS.join('|')) throw new Error('Altrumo package list columns have changed');
  const found = new Map<string, ListedPackage>();
  for (const r of all.slice(header + 1)) {
    if (r.length !== LIST_COLUMNS.length || isBlank(r) || r[0] === LIST_COLUMNS[0]) continue;
    const [code, name, dept, serviceCode, service] = r;
    if (!code || !name) throw new Error('Altrumo package list has a row without a package');
    let p = found.get(name);
    if (!p) found.set(name, (p = { name, versions: [] }));
    let version = p.versions.find((v) => v.code === code);
    if (!version) p.versions.push((version = { code, services: [] }));
    version.services.push({ code: serviceCode, name: service, dept });
  }
  if (!found.size) throw new Error('Altrumo package list is empty');
  return [...found.values()];
}

type Source = Pick<Altrumo, 'birt'>;

export const packageSales = async (altrumo: Source, from: string, to: string, sizes: Sizes) =>
  parsePackageSales(
    await altrumo.birt(
      {
        ReportName: 'Services Inside Package report',
        ReportFileName: 'servicesInsidePackage.rptdesign',
        ReportPath: 'reports/his/servicesInsidePackage.jsf',
        branchId: BRANCH.id,
        branchName: BRANCH.name,
        packageOrderFromDate: slashed(from),
        packageOrderToDate: slashed(to),
        invAppFromDate: '',
        invAppToDate: '',
        invoiceNo: '',
        packageName: '',
        serviceName: '',
        serviceDisplayName: '',
        ServiceCode: '',
        visitType: '',
        serviceType: 'Both',
        serviceGroupId: ''
      },
      TIMEOUT_MS
    ),
    from,
    to,
    sizes
  );

export const packageList = async (altrumo: Source) =>
  parsePackageList(
    await altrumo.birt({
      ReportName: 'Package Component Master',
      ReportFileName: 'PackageComponentMaster.rptdesign',
      ReportPath: 'reports/his/packageComponentMaster.jsf',
      branchId: BRANCH.id,
      branchName: BRANCH.name,
      service_id: '',
      service_name: ''
    })
  );
