/**
 * How long a sign-in lasts. Kept free of server imports so middleware (edge) can use it too.
 *
 * - Installed app (PWA, from the home screen): 24 hours, renewed each time the app checks the
 *   session (opening it or coming back to it), so opening it once a day keeps you signed in.
 * - Browser tab: unchanged, 1 hour since the session was last renewed.
 *
 * The cookie itself lives for the longer period; the browser limit is enforced from the token's
 * `iat`, which next-auth resets every time it re-issues the token.
 */
export const PWA_SESSION_SEC = 24 * 60 * 60;
export const BROWSER_SESSION_SEC = 60 * 60;

/** True when a browser (non-PWA) session has gone past its hour. Tokens from before this change count as browser. */
export function isBrowserSessionExpired(token: { pwa?: boolean; iat?: unknown }): boolean {
  if (token.pwa === true) return false;
  if (typeof token.iat !== 'number') return false;
  return Date.now() / 1000 - token.iat > BROWSER_SESSION_SEC;
}
