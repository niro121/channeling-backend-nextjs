/** Who buys the package. company: an employer, bank or insurer. public: anyone. */
export type PackageGroup = 'company' | 'public';
const isGroup = (v: unknown): v is PackageGroup => v === 'company' || v === 'public';

const COMPANY =
  /\b(ceb|slt|boc|dsi|aia|afc|mas|moh|commercial bank|people'?s bank|load ?star|star garment|watawala|miami|lalan|p[ae]lwaththa|keells|water board|lions club|police|galle medical association|trend setters|happy cook|hotel|jetwing|zimmer rest|faculty)\b/i;
const PUBLIC = /health|executive|comprehensive|screening|check ?up|medical package|diabetic|women|father|mother|valentine/i;

/** First sorting by name; null when the name says too little. A person's choice in HealthPackage.group wins. */
export function groupOf(name: string, chosen?: string | null): PackageGroup | null {
  if (isGroup(chosen)) return chosen;
  if (COMPANY.test(name)) return 'company';
  return PUBLIC.test(name) ? 'public' : null;
}

/** Altrumo's own laboratory departments, such as "RHD Biochemistry" and "RHD 1Out Lab D". */
export const isLab = (dept: string) => /^RHD\b|^Laboratory/i.test(dept);
