# App sign-in and the API list

**Every API is listed in one place:** Admin → API clients → **All APIs** (`/admin/api-clients/reference`), with samples,
errors and a Postman file. It is made from `lib/api-reference.ts`; when a route changes, change it there.

`/api/app-auth/*` is the one sign-in for apps where a person uses their own hospital account through an API.
Ayu Studio uses it now. The web apps keep their own logins, and `/api/public/token` is for other systems, not people.

## What every app gets

- A second step (SMS or authenticator app) for everyone.
- 5 wrong tries, then closed for 15 minutes: one count per person for all the apps (`lib/login-attempts.ts`).
- An access token for 15 minutes and a refresh token that changes every time.
- The sign-in ends when the password changes, the person loses access or is deactivated, or the API client is blocked.
- Sign-ins are kept in `AppSession` and written to the activity log as `<app>.signedIn`, `<app>.signInFailed` and so on.

## Adding an app

1. Add its scope in `lib/api-client-scopes.ts`, and its access switch in `types/user-group.ts`.
2. Add its entry in `LOGIN_APPS` (`lib/app-auth.ts`): name, scope, access, how long a sign-in lasts, and which
   `/api/management` routes its tokens open.
3. Add its activity log actions (`lib/activity-actions.ts` and `lib/activity-actions-audit.ts`).
4. Create an API client with that scope, one for staging and one for live. Only the client ID goes in the app.
5. Add it to `lib/api-reference.ts`.

Not built yet: signing in without a second step (riders), doctor accounts (doctor app), and checking a driver profile.

## Settings

`APP_AUTH_JWT_SECRET`: 32 characters or more, its own value. Without it, app sign-in is off.

## Checking it

`scripts/verify-app-auth.ts` runs the whole sign-in against a throwaway local database.
