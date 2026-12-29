/** Courier shares MANAGEMENT_DATABASE_URL with tasks. */
export function isCourierConfigured(): boolean {
  return Boolean(process.env.MANAGEMENT_DATABASE_URL?.trim());
}
