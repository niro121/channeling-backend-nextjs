/** The 14 weekly sheets of the KPI workbook: where each figure is, and what it means. */
type Field = {
  id: string;
  column: string;
  of: 'revenue' | 'count' | 'part';
  /** The heading that must be above it, so a moved column is noticed and never read as something else */
  head: [cell: string, text: string];
};

export type SheetPlan = { id: string; name: string; tab: string | RegExp; enter: string; unit: string | null; fields: Field[] };

const field = (id: string, column: string, of: Field['of'], text: string, row = 3, headColumn = column): Field => ({ id, column, of, head: [`${headColumn}${row}`, text] });
const countAndRevenue = (revenue = 'Income') => [field('count', 'E', 'count', 'Count'), field('revenue', 'G', 'revenue', revenue)];
/** A room type's cash and insurance days, in two columns under one heading */
const rooms = (id: string, cash: string, insurance: string, text: string): Field[] => [field(`${id}-cash`, cash, 'count', text), field(`${id}-insurance`, insurance, 'count', text, 3, cash)];

export const KPI_SHEETS: SheetPlan[] = [
  { id: 'channel', name: 'Channel', tab: 'CHANNEL', enter: 'Count and revenue', unit: 'bookings', fields: countAndRevenue('Revenue') },
  { id: 'pharmacy', name: 'Pharmacy', tab: 'PHARMACY', enter: 'Count and income', unit: 'bills', fields: countAndRevenue() },
  { id: 'lab', name: 'Lab', tab: 'LAB', enter: 'Count and income', unit: 'bills', fields: countAndRevenue() },
  { id: 'opd', name: 'OPD', tab: 'OPD', enter: 'Count and income', unit: 'visits', fields: countAndRevenue() },
  {
    id: 'ambulance', name: 'Ambulance', tab: 'AMBULANCE', enter: 'Outpatient and inpatient income', unit: null,
    fields: [field('outpatient', 'E', 'revenue', 'OP', 4), field('inpatient', 'F', 'revenue', 'IP', 4)]
  },
  {
    id: 'admission', name: 'Admission', tab: 'ADMISSION', enter: 'Total, medical and surgical, luxury and standard, room types', unit: 'admissions',
    fields: [
      field('count', 'E', 'count', 'Count'), field('medical', 'G', 'part', 'Medicals'), field('surgical', 'H', 'part', 'Surgicals'),
      field('luxury', 'Q', 'part', 'Count'), field('standard', 'Z', 'part', 'Count'),
      field('luxury-cath', 'AK', 'part', 'Cath'), field('luxury-other', 'AL', 'part', 'Other'),
      field('superior-cath', 'AM', 'part', 'Cath'), field('superior-other', 'AN', 'part', 'Other'), field('icu', 'AO', 'part', 'ICU', 2)
    ]
  },
  {
    id: 'surgery', name: 'Surgery', tab: 'SURGERY', enter: 'Total, four kinds of endoscopy, IOL, LSCS, normal deliveries, others', unit: 'surgeries',
    fields: [
      field('count', 'E', 'count', 'Count'), field('col', 'I', 'part', 'COL'), field('cys', 'J', 'part', 'CYS'), field('sig', 'K', 'part', 'SIG'), field('ogd', 'L', 'part', 'OGD'),
      field('iol', 'M', 'part', 'IOL', 2), field('lscs', 'N', 'part', 'LSCS', 2), field('nd', 'O', 'part', 'ND', 2), field('others', 'P', 'part', 'OTHERS', 2)
    ]
  },
  { id: 'radiology', name: 'Radiology', tab: 'RADIOLOGY', enter: 'X-ray and CT scans', unit: 'scans', fields: [field('xray', 'E', 'count', 'X- Ray', 4), field('ct', 'F', 'count', 'CT Scan', 4)] },
  { id: 'mri', name: 'MRI', tab: 'MRI', enter: 'Outpatient and inpatient', unit: 'scans', fields: [field('outpatient', 'E', 'count', 'OP', 4), field('inpatient', 'F', 'count', 'IP', 4)] },
  // Laid out by doctor instead of by week, a new sheet each month: lib/kpis/workbook.ts reads its total row.
  { id: 'mri-consultants', name: 'MRI by consultant', tab: /^MRI (CONSULTANT|DOCTOR) WISE/i, enter: 'Scans for each doctor', unit: 'scans', fields: [] },
  {
    id: 'cath-lab', name: 'Cath lab', tab: 'CATH LAB', enter: 'PCI, PPM, CAG and five other procedures', unit: 'procedures',
    fields: (['PCI', 'PPM', 'CAG', 'TACE', 'TA', 'TPM', 'POBA', 'Pericardiocentasis'] as const).map((name, i) => field(name.toLowerCase(), 'EFGHIJKL'[i], 'count', name, 4))
  },
  {
    id: 'occupancy', name: 'Weekly occupancy', tab: 'Weekly Occupancy', enter: 'Days by room type, cash and insurance', unit: 'room days',
    fields: [...rooms('700', 'E', 'F', '700'), ...rooms('400', 'G', 'H', '400'), ...rooms('500', 'I', 'J', '500'), ...rooms('icu', 'K', 'L', 'ICU/ HDU'), ...rooms('suites', 'M', 'N', 'Kings Court & Presidencial Suit')]
  },
  { id: 'dialysis', name: 'Dialysis', tab: 'DIALYSIS', enter: 'Count', unit: 'sessions', fields: [field('count', 'E', 'count', 'Weekly')] },
  { id: 'fertility', name: 'Fertility', tab: 'FERTILITY', enter: 'IUI, BSA and AID', unit: 'procedures', fields: [field('iui', 'E', 'count', 'IUI', 4), field('bsa', 'F', 'count', 'BSA', 4), field('aid', 'G', 'count', 'AID', 4)] }
];
