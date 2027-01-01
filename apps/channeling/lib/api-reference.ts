import "server-only"

/**
 * Every API other apps and systems can call, in one place. Admin → API clients → All APIs shows it, and the
 * Postman file is made from it. When you add or change a route, change it here too.
 * Samples are made up: never put real people, figures, client IDs or secrets here.
 */
export type ApiField = { name: string; required?: boolean; note: string }
export type ApiEndpoint = {
  method: "GET" | "POST" | "PATCH" | "DELETE"
  /** May include sample query values */
  path: string
  title: string
  note?: string
  /** No sign-in or token needed */
  open?: boolean
  fields?: ApiField[]
  body?: object
  /** 200 unless said otherwise */
  status?: number
  response?: object
  errors?: [status: number, meaning: string][]
}
export type ApiGroup = {
  id: string
  title: string
  server: "channeling" | "management"
  usedBy: string
  /** How a caller proves who they are, in plain words */
  access: string
  /** Sent with every call, except to `open` endpoints */
  headers?: Record<string, string>
  errorShape: object
  endpoints: ApiEndpoint[]
}

const ID = "665f1c2e9b1d4a0012ab34cd"
const DAY = "YYYY-MM-DD"
const req = (name: string, note: string): ApiField => ({ name, required: true, note })
const opt = (name: string, note: string): ApiField => ({ name, note })
const FROM_TO = "from=2026-12-01&to=2026-12-07"

const APP_ERROR = { success: false, errorCode: "signed_out", message: "Please sign in again." }
const PUBLIC_ERROR = { error: "invalid_token", error_description: "Missing or invalid Bearer token" }
const PLAIN_ERROR = { error: "Unauthorized" }

const passwordErrors: [number, string][] = [
  [400, "invalid_input: something is missing"],
  [401, "invalid_credentials: wrong username or password (the same answer for unknown accounts)"],
  [429, "too_many_tries: 5 wrong tries, closed for 15 minutes"],
]
const readyErrors: [number, string][] = [
  ...passwordErrors,
  [403, "password_change_required: use change-initial-password first"],
  [403, "no_app_access: the user group doesn't allow this app"],
]
const signedInUser = { id: ID, name: "Sample Manager", email: "manager@example.lk", userType: 2, hasAuthenticator: false, hasPhone: true }
const tokenAnswer = { success: true, accessToken: "eyJhbGciOi...", expiresIn: 900, refreshToken: `${ID}.x1Y2z3...`, user: signedInUser }
const credentials = { identifier: "manager@example.lk", password: "YOUR_PASSWORD" }

const appAuth: ApiGroup = {
  id: "app-auth",
  title: "App sign-in",
  server: "channeling",
  usedBy: "Ayu Studio now. The riders app and doctor app can move here later.",
  access: "Send the app's client ID. It is not a secret and it decides which app is signing in; its API client needs that app's scope. Never put the client secret in an app.",
  headers: { "X-Client-Id": "YOUR_CLIENT_ID" },
  errorShape: APP_ERROR,
  endpoints: [
    {
      method: "POST", path: "/api/app-auth/check-login", title: "1. Check the password",
      note: "Returns the ways this person can confirm it's them: \"1\" authenticator app, \"2\" SMS. Everyone needs a second step.",
      fields: [req("identifier", "Email or username"), req("password", "Their password")],
      body: credentials, response: { success: true, allowedMethods: ["2"] }, errors: readyErrors,
    },
    {
      method: "POST", path: "/api/app-auth/request-2fa-code", title: "2. Get a code",
      note: "SMS: a code is sent. Authenticator app: returns twoFactorToken to send back when signing in. First-time authenticator set-up (needsSetup, secret, uri) is only offered to people who have no phone number and no authenticator.",
      fields: [req("identifier", "Email or username"), req("password", "Their password"), req("method", "\"1\" or \"2\", from step 1")],
      body: { ...credentials, method: "2" },
      response: { success: true, needsSetup: false, message: "We sent a code to the number ending 567." },
      errors: [...readyErrors, [400, "invalid_method: not one of the ways from step 1"], [503, "sms_failed: the SMS couldn't be sent"]],
    },
    {
      method: "POST", path: "/api/app-auth/login", title: "3. Sign in",
      note: "The access token lasts 15 minutes. Keep the refresh token encrypted on the device.",
      fields: [
        req("identifier", "Email or username"), req("password", "Their password"), req("code", "The 6 digits"),
        opt("twoFactorToken", "From step 2, only with an authenticator app"), opt("deviceName", "Shown in the activity log"),
      ],
      body: { ...credentials, code: "123456", twoFactorToken: "", deviceName: "Front desk Mac" },
      response: tokenAnswer, errors: [...readyErrors, [401, "invalid_code: wrong or expired code"]],
    },
    {
      method: "POST", path: "/api/app-auth/refresh", title: "4. Renew the sign-in",
      note: "Gives new access and refresh tokens; always keep the newest. Using an old refresh token later than a minute ends the sign-in, because it means it was copied.",
      fields: [req("refreshToken", "The newest one")],
      body: { refreshToken: "YOUR_REFRESH_TOKEN" }, response: tokenAnswer,
      errors: [
        [401, "signed_out: ended, unused too long (24 hours in Ayu Studio), older than 30 days, or the password changed"],
        [409, "try_again: two renewals at once; try again"],
      ],
    },
    {
      method: "POST", path: "/api/app-auth/logout", title: "5. Sign out",
      fields: [req("refreshToken", "The newest one")],
      body: { refreshToken: "YOUR_REFRESH_TOKEN" }, response: { success: true },
    },
    {
      method: "POST", path: "/api/app-auth/change-initial-password", title: "First sign-in: choose a new password",
      note: "Only when step 1 answers password_change_required. At least 8 characters with upper and lower case, a number and a special character, and no spaces.",
      fields: [req("identifier", "Email or username"), req("currentPassword", "The one an admin gave"), req("newPassword", "The new one")],
      body: { identifier: "manager@example.lk", currentPassword: "PASSWORD_FROM_ADMIN", newPassword: "NEW_PASSWORD" },
      response: { success: true }, errors: [...passwordErrors, [400, "password_not_changed: the message says why"]],
    },
  ],
}

const studioErrors: [number, string][] = [
  [401, "unauthorized: no token, or it has ended. Renew it, or sign in again"],
  [403, "no_app_access: not allowed to use Ayu Studio"],
  [403, "forbidden: this person may not see this"],
]
const badDates: [number, string] = [400, "invalid_input: dates not accepted"]
const studioRange = { from: "2026-12-01", to: "2026-12-07", days: 7, previousFrom: "2026-11-24", previousTo: "2026-11-30" }

const studioChanneling: ApiGroup = {
  id: "studio-channeling",
  title: "Ayu Studio: booking figures",
  server: "channeling",
  usedBy: "Ayu Studio. The management app calls the same addresses with its own token.",
  access: "The access token from App sign-in. The person needs \"Sign in to Ayu Studio\". Totals only: no patient details.",
  headers: { Authorization: "Bearer YOUR_APP_ACCESS_TOKEN" },
  errorShape: { success: false, errorCode: "unauthorized", message: "Unauthorized" },
  endpoints: [
    {
      method: "GET", path: "/api/management/me", title: "Who am I, and what may I see",
      note: "The full answer also has the management app's own sections.",
      response: { success: true, isAdmin: false, userId: ID, name: "Sample Manager", features: { packages: { view: true, edit: true } }, overview: { collectionCentres: true, wellness: true, kpis: true }, ai: { chat: true } },
      errors: studioErrors.slice(0, 2),
    },
    {
      method: "GET", path: `/api/management/insights?${FROM_TO}`, title: "Which dashboard cards may I see",
      fields: [opt("from, to", `${DAY}, 92 days at most. Today when left out`)],
      response: { success: true, modules: ["revenue", "bookings"], range: studioRange }, errors: [badDates, ...studioErrors.slice(0, 2)],
    },
    {
      method: "GET", path: `/api/management/insights/revenue?${FROM_TO}`, title: "One dashboard card",
      note: "The last part of the address is the card: revenue, bookings, top-doctors, session-fill, booking-behaviour, leakage or specialities. Each has its own permission and its own data shape (types/management-insights.ts). `change` is a fraction: 0.12 is 12% up.",
      fields: [opt("from, to", `${DAY}, 92 days at most. Today when left out`), opt("X-Studio-Source: ayu (header)", "Marks a lookup by Ayu: it is logged and also needs \"Chat with Ayu\"")],
      response: { success: true, range: studioRange, data: { value: 112000, previous: 100000, change: 0.12, paidBookings: 56, averagePerBooking: 2000, series: [{ date: "2026-12-01", value: 16000 }] } },
      errors: [badDates, ...studioErrors, [404, "not_found: unknown card"]],
    },
    {
      method: "POST", path: "/api/management/exports", title: "Record that a PDF was saved",
      note: "Only adds a line to the activity log.",
      fields: [req("page", "dashboard, centres or wellness"), req("from, to", DAY)],
      body: { page: "dashboard", from: "2026-12-01", to: "2026-12-07" }, response: { success: true }, errors: [badDates, ...studioErrors.slice(0, 2)],
    },
  ],
}

const studioManagement: ApiGroup = {
  id: "studio-management",
  title: "Ayu Studio: collection centres, packages and KPIs",
  server: "management",
  usedBy: "Ayu Studio",
  access: "The same access token from App sign-in. The management app asks channeling who it is on every call. Collection centres and their alerts need the collection centres permission, packages the wellness one, and KPIs the KPIs one. Totals only: no patient details.",
  headers: { Authorization: "Bearer YOUR_APP_ACCESS_TOKEN" },
  errorShape: { success: false, errorCode: "forbidden", message: "Permission denied" },
  endpoints: [
    {
      method: "GET", path: `/api/studio/collection-centres?${FROM_TO}`, title: "Collection centre figures",
      note: "Points are days, or months for long ranges.",
      fields: [opt("from, to", `${DAY}, up to today, two years at most`)],
      response: {
        success: true,
        data: {
          range: studioRange, comparable: true, monthly: false,
          totals: { count: 120, hospitalFee: 150000, centerFee: 30000, net: 120000, centres: 1 },
          previous: { count: 100, hospitalFee: 125000, centerFee: 25000, net: 100000, centres: 1 },
          series: [{ bucket: "2026-12-01", net: 17000, centres: 1, previousBucket: "2026-11-24", previous: 15000, previousCentres: 1, soFar: false }],
          centres: [{ code: "CC001", name: "Sample Centre", listed: true, place: null, count: 120, hospitalFee: 150000, centerFee: 30000, net: 120000, previousNet: 100000, change: 0.2, lastDay: "2026-12-07", trend: [17000] }],
          centresListed: true, missingDays: 0, audits: [], lastReadAt: "2026-12-08T01:00:00.000Z", passwordDays: 20,
        },
      },
      errors: [badDates, ...studioErrors],
    },
    {
      method: "GET", path: `/api/studio/packages?${FROM_TO}`, title: "Health packages and their sales",
      fields: [opt("from, to", `${DAY}, up to today, two years at most`)],
      response: {
        success: true,
        data: {
          canEdit: true, range: studioRange, comparable: true, monthly: false,
          series: [{ bucket: "2026-12-01", read: true, previousBucket: "2026-11-24", previousRead: true, soFar: false }],
          packages: [{
            id: ID, name: "Sample Basic Package", listed: true, wellness: true, focus: true, buyer: "public",
            sold: 4, credit: 0, cancelled: 0, income: 40000, listValue: 48000, previousSold: 3, previousIncome: 30000, previousListValue: 36000,
            trend: { sold: [4], income: [40000], previousSold: [3], previousIncome: [30000] },
            services: [{ code: "LAB001", name: "Sample test", lab: true, count: 4, amount: 4000 }],
          }],
          missingDays: 0, audits: [], lastReadAt: "2026-12-08T01:00:00.000Z", passwordDays: 20,
        },
      },
      errors: [badDates, ...studioErrors],
    },
    {
      method: "POST", path: "/api/studio/packages/PACKAGE_ID", title: "Star a package, or remove its star",
      note: "Also needs the package edit permission. Logged.",
      fields: [req("focus", "true to star it, false to remove the star")],
      body: { focus: true }, response: { success: true }, errors: [[400, "invalid_input"], ...studioErrors, [404, "not_found: the package is no longer there"]],
    },
    {
      method: "GET", path: "/api/studio/kpis", title: "Weekly KPI sheets",
      note: "Every weekly sheet with up to 13 weeks, oldest first. Null means it was not entered, not zero. Weeks start on the 1st, 8th, 15th, 22nd and 29th. A change is a fraction, against the same weeks of the month before.",
      response: {
        success: true,
        data: {
          file: "KPI Hospital.xlsx", readAt: "2026-12-27T08:00:00.000Z", nextWeek: { from: "2026-12-22", to: "2026-12-28" },
          sheets: [{
            id: "channel", name: "Channel", enter: "Count and revenue", unit: "bookings", hasRevenue: true,
            weeks: [{ from: "2026-12-15", to: "2026-12-21", revenue: 100000, count: 50 }], latest: { from: "2026-12-15", to: "2026-12-21", revenue: 100000, count: 50 },
            month: { month: "2026-12", revenue: 300000, count: 150, revenueChange: 0.1, countChange: 0.05 }, weeksBehind: 0, revenueMissing: ["2026-10-01"],
          }],
        },
      },
      errors: studioErrors,
    },
    {
      method: "GET", path: "/api/studio/alerts?section=wellness", title: "Alerts about collection centres",
      fields: [req("section", "wellness")],
      response: {
        success: true,
        data: {
          checkedTo: "2026-12-07",
          checks: [{ id: "sharp-drop", title: "Dropped sharply", rule: "How it is found", amount: "What the amount means", reasons: ["Closed for a holiday"] }],
          alerts: [{ id: ID, check: "sharp-drop", subject: "CC001", name: "Sample Centre", since: "2026-12-01", level: "urgent", text: "What happened", hint: null, perWeek: 20000, weeks: [{ from: "2026-12-01", net: 5000 }], status: "open", reason: null, note: null, handledBy: null, handledAt: null }],
        },
      },
      errors: [[400, "invalid_input: unknown section"], ...studioErrors],
    },
    {
      method: "POST", path: "/api/studio/alerts/ALERT_ID", title: "Say what was done about an alert",
      fields: [req("section", "wellness"), req("status", "open, called or known"), opt("reason", "Needed for known: one of that check's reasons"), opt("note", "300 characters at most")],
      body: { section: "wellness", status: "called", reason: null, note: "They reopen on Monday" },
      response: { success: true }, errors: [[400, "invalid_input"], ...studioErrors, [404, "not_found"], [409, "closed: the alert has already closed"]],
    },
    {
      method: "GET", path: "/api/studio/tasks?scope=mine&q=", title: "Tasks",
      note: "Every tasks address needs the management app switch and the Tasks permission, and follows the same rules as the management app. Open tasks, and those closed in the last 14 days.",
      fields: [opt("scope", "mine, created, watching or all. all needs Manage all tasks"), opt("q", "Words in the title, or a number such as T-12")],
      response: { success: true, data: [{ id: ID, number: 12, title: "Cash balance", status: "TODO", priority: "NORMAL", dueAt: "2026-12-10T11:30:00.000Z", assignee: { id: ID, name: "Sample Manager" }, createdBy: { id: ID, name: "Sample Manager" }, commentCount: 0, recurring: false, requireCompletionNote: false, updatedAt: "2026-12-10T04:00:00.000Z" }] },
      errors: studioErrors,
    },
    {
      method: "POST", path: "/api/studio/tasks", title: "Create a task",
      note: "Also needs Create tasks. The person it is given to is notified.",
      fields: [req("title", "200 characters at most"), opt("description", "5000 characters at most"), opt("assigneeId", "Left out: yourself"), opt("dueAt", "YYYY-MM-DDTHH:mm in Sri Lanka time"), opt("priority", "LOW, NORMAL, HIGH or URGENT"), opt("requireCompletionNote", "true: a comment is needed to finish it")],
      body: { title: "Cash balance", assigneeId: ID, dueAt: "2026-12-10T17:00", priority: "NORMAL" }, response: { success: true, data: { id: ID } }, errors: [[400, "invalid_input"], ...studioErrors],
    },
    {
      method: "GET", path: "/api/studio/tasks/TASK_ID", title: "One task, with its comments and history",
      response: { success: true, data: { id: ID, number: 12, title: "Cash balance", status: "TODO", comments: [], activity: [], watchers: [], isWatching: true, can: { edit: true, changeStatus: true, cancel: true, delete: true, comment: true } } },
      errors: [...studioErrors, [404, "not_found: no such task, or not theirs to see"]],
    },
    {
      method: "POST", path: "/api/studio/tasks/TASK_ID", title: "Change a task",
      fields: [req("action", "update (the fields of a new task), status (status, note), comment (body), deleteComment (commentId), watch (watching) or delete")],
      body: { action: "status", status: "DONE", note: "Balance matches" }, response: { success: true }, errors: [[400, "invalid_input"], ...studioErrors, [404, "not_found"]],
    },
    {
      method: "GET", path: "/api/studio/tasks/people", title: "Who a task can be given to",
      response: { success: true, data: [{ id: ID, name: "Sample Manager" }] }, errors: studioErrors,
    },
    {
      method: "GET", path: "/api/studio/tasks/notifications", title: "Task notifications, and how many tasks are open and late",
      response: { success: true, data: { items: [{ id: ID, type: "task_assigned", title: "Sample Manager assigned you a task", message: "T-12: Cash balance", taskId: ID, read: false, createdAt: "2026-12-10T04:00:00.000Z" }], unread: 1, open: 3, overdue: 0 } }, errors: studioErrors,
    },
    {
      method: "POST", path: "/api/studio/tasks/notifications", title: "Mark task notifications read",
      fields: [opt("taskId", "Only this task's. Left out: all of them")],
      body: { taskId: ID }, response: { success: true }, errors: studioErrors,
    },
    {
      method: "GET", path: "/api/studio/tasks/recurring", title: "Recurring tasks",
      note: "Also needs Recurring tasks or Manage all tasks.",
      response: { success: true, data: [{ id: ID, title: "Cash balance", frequency: "WEEKLY", daysOfWeek: [3], dayOfMonth: null, createTime: "08:00", dueTime: "17:00", active: true, nextRunDate: "2026-12-16", canEdit: true }] }, errors: studioErrors,
    },
    {
      method: "POST", path: "/api/studio/tasks/recurring", title: "Create a recurring task",
      note: "Also needs Recurring tasks.",
      fields: [req("title", "200 characters at most"), req("assigneeId", "Who gets it each time"), req("frequency", "DAILY, WEEKLY or MONTHLY"), opt("daysOfWeek", "For WEEKLY: 0 is Sunday"), opt("dayOfMonth", "For MONTHLY: 1 to 31"), opt("createTime", "HH:mm, 08:00 when left out"), opt("dueTime", "HH:mm, 17:00 when left out"), opt("requireCompletionNote", "true when left out")],
      body: { title: "Cash balance", assigneeId: ID, frequency: "WEEKLY", daysOfWeek: [3] }, response: { success: true, data: { id: ID } }, errors: [[400, "invalid_input"], ...studioErrors],
    },
    {
      method: "POST", path: "/api/studio/tasks/recurring/RECURRING_ID", title: "Change a recurring task",
      note: "Tasks it already made stay.",
      fields: [req("action", "update (the fields of a new one), active (active: true or false) or delete")],
      body: { action: "active", active: false }, response: { success: true }, errors: [[400, "invalid_input"], ...studioErrors, [404, "not_found"]],
    },
  ],
}

const needToken: [number, string] = [401, "invalid_token: missing, wrong or expired token, or the client is blocked"]

const session = {
  id: "SESSION_ID", date: "2026-12-10", startTime: "2026-12-10T13:00:00.000Z", startTimeFormatted: "7:00 PM", endTime: "2026-12-10T14:00:00.000Z",
  status: 1, doctorOnLeave: false, minPatientNumber: 1, maxPatientNumber: 50, previousSessionId: null, consecutiveStartNumber: 1, appointmentNo: 12, isFull: false,
  amountLocal: { professionalFee: 1200, hospitalFee: 300, discount: 0, amount: 1500 }, amountForeign: { professionalFee: 8, hospitalFee: 2, discount: 0, amount: 10 },
  location: { id: ID, name: "OPD" }, doctor: { id: ID, title: "Dr", name: "Sample Doctor", code: "DR0001" },
}
const patient = { title: "Mr", name: "Sample Patient", sex: "M", phone: "0770000000", area: "Colombo", remarks: "", foreigner: false }

const publicApi: ApiGroup = {
  id: "public",
  title: "Public API: bookings and agencies",
  server: "channeling",
  usedBy: "The hospital website, DPay and booking partners",
  access: "A token from POST /api/public/token, made with a client ID and secret. For servers only: the secret must never be in an app or a web page.",
  headers: { Authorization: "Bearer YOUR_ACCESS_TOKEN" },
  errorShape: PUBLIC_ERROR,
  endpoints: [
    {
      method: "POST", path: "/api/public/token", title: "Get a token", open: true, note: "Lasts one hour. Also accepts form-urlencoded.",
      fields: [req("grant_type", "client_credentials"), req("client_id", "From Admin → API clients"), req("client_secret", "Shown once, when the client is made")],
      body: { grant_type: "client_credentials", client_id: "YOUR_CLIENT_ID", client_secret: "YOUR_CLIENT_SECRET" },
      response: { access_token: "eyJhbGciOi...", token_type: "Bearer", expires_in: 3600 }, errors: [[401, "Wrong client ID or secret, or the client is blocked"]],
    },
    {
      method: "GET", path: "/api/public/sessions?doctorCode=DR0001&fromDate=2026-12-10&paymentMode=api", title: "A doctor's sessions, with prices",
      fields: [req("doctorCode", "Such as DR0001"), opt("fromDate", `${DAY}, today when left out`), opt("paymentMode", "api (card), agent (agency credit) or oncall (pay at the hospital). Prices depend on it")],
      note: "status 0 means it can't be booked: full, past, doctor on leave, or an earlier linked session isn't full yet. apiFee is already inside hospitalFee.",
      response: { sessions: [{ ...session, advancedBookingEnabled: true, paymentMode: "api", apiFeeLocal: 50, apiFeeForeign: 0 }] }, errors: [[400, "invalid_request"], needToken],
    },
    {
      method: "GET", path: "/api/public/bookings?doctorCode=DR0001&sessionId=SESSION_ID", title: "Bookings of a session", note: "Contains patient details.",
      fields: [req("doctorCode", "Such as DR0001"), opt("sessionId", "This or date is needed"), opt("date", `${DAY}: all sessions that day`), opt("includePending", "true to include unpaid ones")],
      response: { bookings: [{ id: "BOOKING_ID", appointmentNo: 12, status: 1, statusLabel: "Paid", patient, session: { id: "SESSION_ID", date: "2026-12-10", startTimeFormatted: "7:00 PM", location: { id: ID, name: "OPD" } } }] },
      errors: [[400, "invalid_request"], needToken],
    },
    {
      method: "POST", path: "/api/public/bookings", title: "Make a booking", status: 201,
      note: "For api and agent the booking is paid (status 1). For oncall it is pending (status 0), allowed only on sessions with advancedBookingEnabled.",
      fields: [
        req("sessionId", "From the sessions call"), req("title, name, sex, phone, area", "The patient. area is a name from the areas call"),
        opt("paymentMode", "api, agent or oncall"), opt("amount", "Needed when paid: must match the session's price for that paymentMode"),
        opt("agencyId, bookReference", "Needed when paid"), opt("foreigner, remarks, paid", "paid is ignored when paymentMode is sent"),
      ],
      body: { sessionId: "SESSION_ID", agencyId: "AGENCY_ID", bookReference: "BOOK01", title: "Mr", name: "Sample Patient", sex: "M", phone: "0770000000", area: "Colombo", paymentMode: "agent", amount: 1500 },
      response: { booking: { id: "BOOKING_ID", appointmentNo: 5, status: 1, statusLabel: "Paid", agencyRef: "BOOK01", amount: 1500, fees: { professionalFee: 1200, hospitalFee: 300, discount: 0, amount: 1500 } } },
      errors: [[400, "booking_error_code says why, such as AMOUNT_ERROR"], needToken],
    },
    {
      method: "GET", path: "/api/public/doctors?keyword=cardio", title: "Doctors", fields: [opt("keyword", "Name, code, title or speciality")],
      response: { doctors: [{ id: ID, title: "Dr.", name: "Sample Doctor", code: "DR0001", specialityId: ID, specialityName: "Cardiology" }] }, errors: [needToken],
    },
    {
      method: "GET", path: "/api/public/areas?keyword=colombo", title: "Areas for booking forms", fields: [opt("keyword", "Area name")],
      response: { areas: [{ id: ID, name: "Colombo" }] }, errors: [needToken],
    },
    {
      method: "GET", path: "/api/public/agencies/by-code/001", title: "An agency by its code",
      response: { agency: { id: "AGENCY_ID", code: "001", name: "Sample Agency", status: 1, hasLinkedPayableAccount: true } },
      errors: [[400, "no_linked_account"], needToken, [404, "Unknown or unpublished"]],
    },
    {
      method: "GET", path: "/api/public/agencies/AGENCY_ID/balance", title: "An agency's balance",
      response: { agencyId: "AGENCY_ID", agencyCode: "001", name: "Sample Agency", balance: 12500, allowedCreditLimit: 5000, availableCredit: 17500 }, errors: [needToken, [404, "Unknown or unpublished"]],
    },
    {
      method: "GET", path: "/api/public/agencies/AGENCY_ID/statement?dateFrom=2026-12-01&dateTo=2026-12-07", title: "An agency's statement",
      fields: [req("dateFrom, dateTo", `${DAY} or ${DAY}THH:mm, 62 days at most`)],
      response: {
        agencyId: "AGENCY_ID", agencyName: "Sample Agency", agencyCode: "001", accountLinked: true, accountName: "Agent Payable", openingBalance: 12500, closingBalance: 10500,
        rows: [{ no: 1, date: "2026-12-02T04:30:00.000Z", particulars: "Booking", appointmentDateTime: "10/12/2026 19:00", receiptNo: "RCPT-001", docFee: 1500, hosFee: 500, discount: 0, amount: -2000, runningBalance: 10500, comments: "", createdBy: "System" }],
      },
      errors: [[400, "Wrong dates"], needToken, [404, "Unknown or unpublished"]],
    },
    {
      method: "GET", path: "/api/public/postman-collection", title: "Postman file for partners", open: true, note: "Public API samples only. Anyone can download it.",
    },
  ],
}

/** The five lists that other hospital systems keep in step all work the same way. */
function list(name: string, one: string, sample: Record<string, unknown>, filters: ApiField[], body: Record<string, unknown>, fields: ApiField[]): ApiEndpoint[] {
  const path = `/api/public/${name}`
  const label = one[0].toUpperCase() + one.slice(1)
  const missing: [number, string] = [404, "not_found"]
  return [
    { method: "GET", path: `${path}?page=1&limit=10`, title: `${label}: list`, fields: [opt("page, limit", "limit is 100 at most"), opt("keyword", "Search"), ...filters], response: { [name]: [sample], totalRecords: 1 }, errors: [[400, "invalid_request"], needToken] },
    { method: "GET", path: `${path}/ID`, title: `${label}: one`, response: { [one]: sample }, errors: [needToken, missing] },
    { method: "POST", path, title: `${label}: add`, status: 201, fields, body, response: { [one]: sample }, errors: [[400, "invalid_request, with validation_errors"], needToken] },
    { method: "PATCH", path: `${path}/ID`, title: `${label}: change`, note: "Send only what changes.", body: { status: 0 }, response: { [one]: { ...sample, status: 0 } }, errors: [[400, "invalid_request"], needToken, missing] },
    { method: "DELETE", path: `${path}/ID`, title: `${label}: delete`, note: "Deletes for good.", response: { deleted: true, id: "ID" }, errors: [needToken, missing] },
    { method: "POST", path: `${path}/bulk-delete`, title: `${label}: delete several`, note: "Deletes for good.", fields: [req("ids", "A list of ids")], body: { ids: ["ID_1", "ID_2"] }, response: { deleted: true, count: 2 }, errors: [[400, "invalid_request"], needToken] },
  ]
}
const status = opt("status", "1 published, 0 not")
const since = opt("updatedSince", "Date and time: only what changed after it")
const publishedOnly = opt("publishedOnly", "true for published ones only")
const locationBody = { name: "Sample Branch", code: "SB1", addressLine1: "", addressLine2: "", city: "Galle", branchType: 2, status: 1, order: 1, color: null }
const staffBody = { code: "ST-0001", title: "Mrs", name: "Sample Person", nic: "SAMPLE_NIC", dateOfBirth: null, gender: "F", contactMobile: "0770000000", address: "Sample address", dateJoined: "2026-01-01", status: 1 }

const publicLists: ApiGroup = {
  id: "public-lists",
  title: "Public API: departments, locations, zones, rooms and staff",
  server: "channeling",
  usedBy: "Other hospital systems that share these lists",
  access: "The same token as the Public API. Any API client that isn't blocked can read, change and delete here, so give clients out carefully.",
  headers: { Authorization: "Bearer YOUR_ACCESS_TOKEN" },
  errorShape: PUBLIC_ERROR,
  endpoints: [
    ...list("departments", "department", { id: "ID", name: "Radiology", description: null, institution: 0, status: 1 }, [opt("institution", "0 RH, 1 RHD, 2 RHT, 3 RPS"), status, since],
      { name: "Radiology", description: null, institution: 0, status: 1 }, [req("name", "Name"), opt("description, institution, status", "institution: 0 RH, 1 RHD, 2 RHT, 3 RPS")]),
    ...list("locations", "location", { id: "ID", ...locationBody }, [opt("branchType", "1 main, 2 branch, 3 collection centre"), status, publishedOnly, since],
      locationBody, [req("name, code", "Name and code"), opt("addressLine1, addressLine2, city, branchType, status, order, color", "branchType: 1 main, 2 branch, 3 collection centre")]),
    ...list("zones", "zone", { id: "ID", name: "Ground floor", description: null, locationId: "LOCATION_ID", status: 1 }, [opt("locationId", "One location"), status, publishedOnly, since],
      { name: "Ground floor", description: null, locationId: "LOCATION_ID", status: 1 }, [req("name, locationId", "Name and its location"), opt("description, status", "")]),
    ...list("rooms", "room", { id: "ID", number: "101", description: "", status: 1, locationId: "LOCATION_ID", zoneId: "ZONE_ID" }, [opt("locationId, zoneId", "One location or zone"), status, publishedOnly, since],
      { number: "101", description: "", locationId: "LOCATION_ID", zoneId: "ZONE_ID", status: 1 }, [req("number, locationId, zoneId", "Room number and where it is"), opt("description, status", "")]),
    ...list("staff", "staff", { id: "ID", ...staffBody }, [], staffBody, [req("code, title, name, nic, gender, contactMobile, address", "Contains personal details"), opt("dateOfBirth, dateJoined, status", `Dates are ${DAY}`)]),
  ],
}

const shift = {
  id: "SHIFT_ID", userId: "USER_ID", status: 1, statusLabel: "active", locationId: "LOCATION_ID", locationName: "Main", locationCode: "M1",
  startedAt: "2026-12-07T02:30:00.000Z", endsAt: "2026-12-07T10:30:00.000Z", expired: false, canPause: true, canResume: false, floatBalanceCents: 500000, floatRequest: null,
}
const shifts: ApiGroup = {
  id: "shifts",
  title: "Public API: cashier shifts and journals",
  server: "channeling",
  usedBy: "DPay",
  access: "The same token as the Public API. Any API client that isn't blocked can use these.",
  headers: { Authorization: "Bearer YOUR_ACCESS_TOKEN" },
  errorShape: PUBLIC_ERROR,
  endpoints: [
    { method: "GET", path: "/api/public/shifts/current?userId=USER_ID", title: "A cashier's open shift", fields: [req("userId", "Their channeling user id")], note: "shift is null when none is open.", response: { shift }, errors: [[400, "invalid_request"], needToken] },
    { method: "POST", path: "/api/public/shifts/pause", title: "Pause a shift", fields: [req("userId", "Their channeling user id")], body: { userId: "USER_ID" }, response: { shift: { ...shift, statusLabel: "paused", canPause: false, canResume: true } }, errors: [[400, "shift_pause_failed: the description says why"], needToken] },
    { method: "POST", path: "/api/public/shifts/resume", title: "Resume a shift", fields: [req("userId", "Their channeling user id")], body: { userId: "USER_ID" }, response: { shift }, errors: [[400, "shift_resume_failed: the description says why"], needToken] },
    {
      method: "GET", path: "/api/public/shifts/journals?referenceType=DpayReceipt&referenceId=RECEIPT_ID", title: "Journals of a payment",
      fields: [req("referenceType", "DpayReceipt or DpayDoctorPayment"), req("referenceId", "Its id in DPay")],
      response: { journals: [{ id: ID, journalNumber: 1, date: "2026-12-07T04:30:00.000Z", description: "Patient payment", referenceType: "DpayReceipt", referenceId: "RECEIPT_ID", locationId: null, lines: [{ id: ID, accountId: ID, accountCode: "1000", accountName: "Sample account", accountType: "ASSET", debitAmount: 150000, creditAmount: 0, memo: null, paymentMethod: 1 }] }] },
      errors: [[400, "invalid_request"], needToken],
    },
    {
      method: "POST", path: "/api/public/shifts/journals", title: "Post a payment to the accounts",
      note: "Changes the accounts. Needs an active shift that hasn't expired. The journal lines keep amounts in cents.",
      fields: [
        req("userId, shiftId", "The cashier and their open shift"), req("kind", "patient_payment, patient_refund, doctor_payment or doctor_payment_cancel"),
        req("paymentMethod", "Payment method number"), req("shares", "Each doctor's part, in rupees"), opt("referenceId, description, whtAmount", "whtAmount is withholding tax"),
      ],
      body: { userId: "USER_ID", shiftId: "SHIFT_ID", kind: "patient_payment", referenceId: "RECEIPT_ID", description: "Patient payment", paymentMethod: 1, shares: [{ doctorId: "DOCTOR_ID", doctorCode: "DR0001", doctorName: "Sample Doctor", amount: 1500 }] },
      response: { journalId: "JOURNAL_ID" }, errors: [[400, "journal_failed: the description says why"], needToken],
    },
  ],
}

const doctorUser = { id: ID, name: "Dr. Sample", email: "doctor@example.lk", username: "DR0001", phone: "0770000000", userType: 3 }
const doctorProfile = { id: ID, title: "Dr.", name: "Sample", code: "DR0001", mobile: "0770000000", phone: null, qualification: "MBBS", registrationNumber: "12345", speciality: { id: ID, name: "Cardiology", code: "CARD" } }
const doctorSession = { ...session, bookings: [{ id: "BOOKING_ID", appointmentNo: 12, status: 1, statusLabel: "Paid", patient }] }
const doctorLogin = { username: "DR0001", password: "YOUR_PASSWORD" }
const noAuth: [number, string] = [401, "Missing, wrong or expired token"]
const notLinked: [number, string] = [404, "not_linked: this user has no doctor profile"]

const doctorApp: ApiGroup = {
  id: "doctor-app",
  title: "Doctor app",
  server: "channeling",
  usedBy: "The doctors' mobile app",
  access: "The doctor signs in and gets a token for 7 days. Doctor accounts only. The integration guide also asks for an X-Client-Access-Token header, but the server doesn't check it today.",
  headers: { Authorization: "Bearer YOUR_DOCTOR_TOKEN" },
  errorShape: PLAIN_ERROR,
  endpoints: [
    { method: "POST", path: "/api/doctor-app/auth/check-login", title: "Check the password", open: true, fields: [req("email or username", "Either one"), req("password", "")], body: doctorLogin, response: { requiresTwoFactor: true, allowedMethods: ["1", "2"] }, errors: [[401, "Invalid credentials"], [403, "requiresPasswordChange: true"]] },
    { method: "POST", path: "/api/doctor-app/auth/request-2fa-code", title: "Get a code", open: true, note: "Only when requiresTwoFactor is true.", fields: [req("email or username", "Either one"), req("password", ""), req("method", "1 authenticator app, 2 SMS")], body: { ...doctorLogin, method: "2" }, response: { message: "A verification code has been sent to your phone" }, errors: [[401, "Invalid credentials"], [403, "Not switched on, or not allowed"], [503, "The SMS couldn't be sent"]] },
    { method: "POST", path: "/api/doctor-app/auth/login", title: "Sign in", open: true, fields: [req("email or username", "Either one"), req("password", ""), opt("twoFactorCode", "When a code is needed"), opt("twoFactorToken", "Authenticator app only")], body: { ...doctorLogin, twoFactorCode: "123456" }, response: { access_token: "eyJhbGciOi...", token_type: "Bearer", expires_in: 604800, user: doctorUser, doctor: doctorProfile }, errors: [[401, "Wrong password or code"], [403, "A code or a password change is needed"]] },
    { method: "POST", path: "/api/doctor-app/auth/change-initial-password", title: "First sign-in: choose a new password", open: true, body: { username: "DR0001", currentPassword: "PASSWORD_FROM_ADMIN", newPassword: "NEW_PASSWORD", confirmPassword: "NEW_PASSWORD" }, response: { success: true, message: "Password updated. Sign in again with your email/username and new password." }, errors: [[400, "The message says why"], [401, "Invalid credentials"]] },
    { method: "GET", path: "/api/doctor-app/auth/me", title: "Who am I", response: { user: doctorUser, doctor: doctorProfile }, errors: [noAuth] },
    { method: "GET", path: "/api/doctor-app/sessions?fromDate=2026-12-10&toDate=2026-12-12", title: "My sessions and bookings", note: "Contains patient details. Today only when nothing is sent.", fields: [opt("fromDate", `${DAY}: that day only, unless toDate is sent`), opt("toDate", DAY), opt("all", "true: everything from today, or from fromDate")], response: { sessions: [doctorSession] }, errors: [noAuth, notLinked] },
    { method: "GET", path: "/api/doctor-app/sessions/SESSION_ID", title: "One of my sessions", note: "Contains patient details.", response: { session: doctorSession }, errors: [noAuth, [404, "Not found, or another doctor's"]] },
    { method: "PATCH", path: "/api/doctor-app/profile", title: "Change my profile", fields: [req("mobile, qualification", ""), opt("phone, addressLine1, addressLine2, city, registrationNumber", "")], body: { mobile: "0770000000", qualification: "MBBS", city: "Galle" }, response: { doctor: { id: ID, code: "DR0001", title: "Dr.", name: "Sample", phone: null, mobile: "0770000000", addressLine1: null, addressLine2: null, city: "Galle", registrationNumber: null, qualification: "MBBS" } }, errors: [[400, "invalid_request, with issues"], noAuth, notLinked] },
    { method: "POST", path: "/api/doctor-app/profile/change-password", title: "Change my password", body: { currentPassword: "YOUR_PASSWORD", newPassword: "NEW_PASSWORD", confirmPassword: "NEW_PASSWORD" }, response: { success: true, message: "Password changed successfully" }, errors: [[400, "The message says why"], noAuth] },
  ],
}

const driver = { id: "DRIVER_ID", displayName: "Sample Driver", licenseNo: null, status: "OFFLINE", active: true, lastSeenAt: null, lastLat: null, lastLng: null, vehicle: { id: ID, plateNo: "ABC-1234", label: null, type: null } }
const driverUser = { id: ID, name: "Sample Driver", email: "driver@example.lk", phone: null }
const ride = {
  id: "RIDE_ID", code: "R-001", status: "IN_PROGRESS", scheduledAt: null, startedAt: "2026-12-07T04:30:00.000Z", completedAt: null,
  route: { id: "ROUTE_ID", name: "Sample route", code: null }, vehicle: { id: ID, plateNo: "ABC-1234", label: null, type: null },
  stops: [{ id: "STOP_ID", sequence: 1, status: "PENDING", collectedAt: null, collectedLat: null, collectedLng: null, collectedAccuracy: null, center: { id: ID, name: "Sample Centre", code: null, address: null, lat: 6.05, lng: 80.22, radiusMeters: 50 } }],
}
const route = { id: "ROUTE_ID", name: "Sample route", code: null, stopCount: 1, stops: [{ sequence: 1, centerId: ID, name: "Sample Centre", code: null, address: null, lat: 6.05, lng: 80.22 }] }
const ridePath = "/api/courier/driver/rides"

const riders: ApiGroup = {
  id: "riders",
  title: "Riders app",
  server: "management",
  usedBy: "The sample collection drivers' mobile app",
  access: "The driver signs in and gets a token for 7 days. Needs Management Courier Drivers → drive, and an active driver profile.",
  headers: { Authorization: "Bearer YOUR_DRIVER_TOKEN" },
  errorShape: PLAIN_ERROR,
  endpoints: [
    { method: "POST", path: "/api/courier/driver/auth/login", title: "Sign in", open: true, fields: [req("email or username", "Either one"), req("password", "")], body: { username: "driver1", password: "YOUR_PASSWORD" }, response: { access_token: "eyJhbGciOi...", token_type: "Bearer", expires_in: 604800, user: driverUser, driver }, errors: [[401, "Invalid credentials"], [403, "No drive permission, or no active driver profile"]] },
    { method: "GET", path: "/api/courier/driver/auth/me", title: "Who am I", response: { user: driverUser, driver }, errors: [noAuth, [403, "Driver profile not found"]] },
    { method: "GET", path: "/api/courier/driver/profile", title: "My profile", note: "The same answer as Who am I.", response: { user: driverUser, driver }, errors: [noAuth] },
    { method: "PATCH", path: "/api/courier/driver/profile", title: "Change my name", fields: [req("name", "2 to 100 characters")], body: { name: "Sample Driver" }, response: { user: driverUser, driver }, errors: [[400, "Too short or too long"], noAuth] },
    { method: "POST", path: "/api/courier/driver/profile/change-password", title: "Change my password", body: { currentPassword: "YOUR_PASSWORD", newPassword: "NEW_PASSWORD", confirmPassword: "NEW_PASSWORD" }, response: { success: true, message: "Password updated" }, errors: [[400, "The message says why"], noAuth] },
    { method: "POST", path: "/api/courier/driver/heartbeat", title: "I'm online, and where I am", fields: [opt("lat, lng", "Position"), opt("status", "ONLINE or OFFLINE")], body: { lat: 6.0535, lng: 80.221, status: "ONLINE" }, response: { driver: { ...driver, status: "ONLINE" } }, errors: [noAuth] },
    { method: "GET", path: "/api/courier/driver/routes", title: "My routes", response: { routes: [route] }, errors: [noAuth] },
    { method: "GET", path: "/api/courier/driver/routes/ROUTE_ID", title: "One route with its stops", response: { route }, errors: [noAuth, [404, "Not one of my routes, or not active"]] },
    { method: "GET", path: `${ridePath}?status=active`, title: "My rides", fields: [opt("status", "active (assigned and in progress), ASSIGNED, IN_PROGRESS, COMPLETED or CANCELED")], response: { rides: [ride] }, errors: [noAuth] },
    { method: "POST", path: ridePath, title: "Start a new ride", status: 201, note: "One open ride at a time.", fields: [req("routeId", "One of my routes")], body: { routeId: "ROUTE_ID" }, response: { ride }, errors: [noAuth, [403, "route_not_allocated"], [409, "ride_already_open"]] },
    { method: "GET", path: `${ridePath}/RIDE_ID`, title: "One ride", response: { ride }, errors: [noAuth, [404, "Not found"]] },
    { method: "POST", path: `${ridePath}/RIDE_ID/start`, title: "Start an assigned ride", response: { ride }, errors: [noAuth, [409, "Wrong status"]] },
    { method: "POST", path: `${ridePath}/RIDE_ID/stops/STOP_ID/collect`, title: "Collected at a stop", fields: [req("lat, lng", "Position"), opt("accuracy", "Metres, 100 at most"), opt("recordedAt", "When, if sent later"), opt("forceOutsideRadius", "true: the driver confirms being outside the centre's radius")], body: { lat: 6.0535, lng: 80.221, accuracy: 10 }, response: { ride, alreadyCollected: false }, errors: [noAuth, [409, "ride_not_in_progress"], [422, "outside_radius or accuracy_too_low"]] },
    { method: "POST", path: `${ridePath}/RIDE_ID/stops/STOP_ID/skip`, title: "Skip a stop", response: { ride }, errors: [noAuth] },
    { method: "POST", path: `${ridePath}/RIDE_ID/complete`, title: "Finish the ride", note: "Every stop must be collected or skipped.", response: { ride: { ...ride, status: "COMPLETED" } }, errors: [noAuth, [422, "stops_pending"]] },
    { method: "POST", path: `${ridePath}/RIDE_ID/cancel`, title: "Cancel the ride", response: { ride: { ...ride, status: "CANCELED" } }, errors: [noAuth, [409, "Already completed"]] },
  ],
}

const staffProfile = { id: ID, name: "Sample Person", email: "person@example.lk", userType: "staff", active: true, userStatus: 1, staffStatus: 1, mobile: "0770000000", staffCode: "ST-0001", title: "Mrs", userGroup: "Front Office", sessionVersion: 42, updatedAt: "2026-11-20T08:15:00.000Z" }
const scopeError: [number, string] = [403, "insufficient_scope"]

const ayuStaff: ApiGroup = {
  id: "ayu-staff",
  title: "Ayu: staff profiles",
  server: "channeling",
  usedBy: "The Ruhunu AI caddie, which runs Ayu",
  access: "The same token as the Public API, and the client needs the scope ayu:staff:read.",
  headers: { Authorization: "Bearer YOUR_ACCESS_TOKEN" },
  errorShape: { error: "insufficient_scope", error_description: "..." },
  endpoints: [
    { method: "GET", path: "/api/ayu/staff-users?search=sample&limit=10", title: "Find staff", fields: [req("search", "Name or email, 2 characters or more"), opt("limit", "10, or 20 at most")], response: { users: [staffProfile] }, errors: [[400, "invalid_request"], needToken, scopeError] },
    { method: "GET", path: "/api/ayu/staff-users/USER_ID", title: "One person", response: { user: staffProfile }, errors: [[400, "invalid_request"], needToken, scopeError, [404, "not_found"]] },
    { method: "POST", path: "/api/ayu/staff-users/status", title: "Are these people still active", fields: [req("ids", "200 at most")], body: { ids: [ID] }, response: { statuses: [{ id: ID, active: true, sessionVersion: 42 }] }, errors: [[400, "invalid_request"], needToken, scopeError] },
  ],
}

const roomRequest = { id: ID, category: "towels", details: "Two, please", status: "new", requestedByName: "Sample Patient", requestedByRole: "patient", note: null, handledByName: null, handledAt: null, createdAt: "2026-12-07T04:30:00.000Z", updatedAt: "2026-12-07T04:30:00.000Z" }
const stay = { stayId: "STAY_ID", phone: "0770000000" }
const stayFields = [req("stayId", "From the match call"), req("phone", "The verified number, checked again every time")]
const roomErrors: [number, string][] = [[400, "invalid_input"], [401, "Wrong key"], [403, "not_on_stay"], [404, "not_found: unknown room code"], [503, "not_configured"]]

const ayuRoom: ApiGroup = {
  id: "ayu-room",
  title: "Ayu: patient rooms",
  server: "channeling",
  usedBy: "The Ruhunu AI caddie only (the QR code in each room)",
  access: "A shared key between the two servers (AYU_ROOM_SERVICE_KEY). Never put it in an app or a web page: these check phone numbers against patients' stays.",
  headers: { "X-Ayu-Room-Key": "YOUR_ROOM_KEY" },
  errorShape: { success: false, errorCode: "unauthorized", message: "Unauthorized" },
  endpoints: [
    { method: "GET", path: "/api/public/ayu-room/ROOM_CODE", title: "The room behind a QR code", response: { success: true, data: { roomNumber: "101", zone: "Ground floor", branch: "Main", hasPatient: true } }, errors: roomErrors },
    { method: "POST", path: "/api/public/ayu-room/ROOM_CODE/match", title: "Does this phone belong to the stay", note: "Only after the phone is verified by SMS. Contains patient details when it matches. A contact also has relationship; no match gives reason: no_patient or not_on_stay.", fields: [req("phone", "The verified number")], body: { phone: "0770000000" }, response: { success: true, data: { matched: true, stayId: "STAY_ID", roomNumber: "101", role: "patient", name: "Sample Patient", patientName: "Sample Patient", patientFirstName: "Sample", bhtNumber: "SAMPLE_BHT", checkedInAt: "2026-12-06T04:30:00.000Z" } }, errors: roomErrors },
    { method: "POST", path: "/api/public/ayu-room/ROOM_CODE/requests", title: "Ask for something", note: "Tells the guest relations staff.", fields: [...stayFields, req("category", "towels, cleaning, food, wifi, tv, maintenance or other"), opt("details", "")], body: { ...stay, category: "towels", details: "Two, please" }, response: { success: true, data: roomRequest }, errors: roomErrors },
    { method: "POST", path: "/api/public/ayu-room/ROOM_CODE/requests/list", title: "This stay's requests", note: "POST, so the phone number stays out of the address. The newest 30.", fields: stayFields, body: stay, response: { success: true, data: [roomRequest] }, errors: roomErrors },
    { method: "POST", path: "/api/public/ayu-room/ROOM_CODE/concerns", title: "Raise a concern", fields: [...stayFields, req("level", "serious or attention"), req("kind", "unhappy, complaint, pain, family_worry, waiting, repeat_request, late_request, low_rating, safety or other"), req("summary", "300 characters at most"), opt("quote, source", "")], body: { ...stay, level: "attention", kind: "waiting", summary: "Still waiting for towels" }, errors: roomErrors },
    { method: "POST", path: "/api/public/ayu-room/ROOM_CODE/feedback", title: "Rate the stay", note: "1 or 2 also raises a concern.", fields: [...stayFields, req("rating", "1 to 5"), opt("comment", "")], body: { ...stay, rating: 5, comment: "Thank you" }, errors: roomErrors },
  ],
}

export const API_GROUPS: ApiGroup[] = [appAuth, studioChanneling, studioManagement, riders, doctorApp, publicApi, publicLists, shifts, ayuStaff, ayuRoom]
