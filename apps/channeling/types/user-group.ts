import type { ResourceWithOptionalActions } from "@archmage/shared";
import { BOOKING_PAYMENT_METHOD_ACTIONS, BOOKING_PAYMENT_RESOURCE } from "@/lib/booking-payment-permissions";
import { REPORT_PERMISSION_ACTIONS } from "@/lib/report-privileges";

export {
  type PermissionAction,
  type ResourcePermissions,
  type Permissions,
  type TwoFactorMethodId,
  type UserGroup,
  type GetUserGroupsParams,
  type GetUserGroupsQuery,
  type GetUserGroupsReturn,
  type ResourceWithOptionalActions,
  PERMISSION_ACTIONS,
} from "@archmage/shared";

// Available resources in the system
export const RESOURCES: ResourceWithOptionalActions[] = [
  { id: "users", name: "Users" },
  { id: "user-groups", name: "User Groups" },
  {
    id: "dashboard",
    name: "Dashboard",
    customActions: [
      { id: "shift-status", name: "Active shift" },
      { id: "today-bookings", name: "Today's bookings" },
      { id: "today-revenue", name: "Today's revenue" },
      { id: "sessions-today", name: "Sessions today" },
      { id: "recent-bookings", name: "Recent bookings" },
      { id: "queue-snapshot", name: "Queue snapshot" },
    ],
  },
  { id: "channel-booking", name: "Channel Booking" },
  { id: "channel-room-dashboard", name: "Channel Room Dashboard", actions: ["view"] },
  {
    id: BOOKING_PAYMENT_RESOURCE,
    name: "Channel Booking – Payment methods",
    customActions: BOOKING_PAYMENT_METHOD_ACTIONS.map((action) => ({
      id: action.id,
      name: action.name,
    })),
  },
  { id: "channel-booking-date", name: "Channel Booking – Change Date", actions: ["view"], actionLabels: { view: "Change Date" } },
  {
    id: "channel-booking-block",
    name: "Channel Booking – Block numbers",
    actions: ["view"],
    actionLabels: { view: "Block / unblock appointment numbers" },
  },
  {
    id: "channel-booking-hidden-sessions",
    name: "Channel Booking – See hidden sessions",
    actions: ["view"],
    actionLabels: { view: "See hidden sessions" },
  },
  {
    id: "channel-booking-forced-booking",
    name: "Channel Booking – Forced bookings",
    actions: ["view"],
    actionLabels: { view: "Book into blocked numbers" },
  },
  { id: "shift", name: "Shift (Channel Booking)" },
  {
    id: "handover",
    name: "Handovers",
    customActions: [
      { id: "view", name: "View" },
      { id: "view-any", name: "View any handover" },
    ],
  },
  { id: "shifts", name: "Shifts" },
  { id: "doctors", name: "Doctors" },
  { id: "sessions", name: "Sessions" },
  { id: "doctor-sessions", name: "Doctor Sessions" },
  {
    id: "bulk-price-change",
    name: "Bulk Price Change",
    actions: ["view", "edit", "delete"],
  },
  { id: "departments", name: "Departments" },
  { id: "patients", name: "Patients" },
  { id: "staff", name: "Staff" },
  { id: "tags", name: "Tags" },
  { id: "zones", name: "Zones" },
  { id: "rooms", name: "Rooms" },
  {
    id: "inventory",
    name: "Inventory",
    customActions: [
      { id: "view", name: "View" },
      { id: "add", name: "Add" },
      { id: "edit", name: "Edit" },
      { id: "delete", name: "Delete" },
      { id: "export", name: "Export to Excel / PDF" },
    ],
  },
  {
    id: "room-inventory",
    name: "Room Inventory",
    customActions: [
      { id: "view", name: "View" },
      { id: "assign", name: "Assign / move items" },
      { id: "export", name: "Export to Excel / PDF" },
    ],
  },
  {
    // Check-in / check-out forms, built on /room-checklists.
    id: "room-checklist-forms",
    name: "Room Checklist Forms",
    customActions: [
      { id: "view", name: "View" },
      { id: "edit", name: "Create / edit forms" },
      { id: "publish", name: "Publish / archive / delete forms" },
      { id: "export", name: "Export forms to Excel / PDF (for approval)" },
    ],
  },
  {
    // Patient room stays: check-in and check-out checklists, filled on the Management app.
    id: "room-stays",
    name: "Room Check-in / Check-out",
    customActions: [
      { id: "view", name: "View rooms, stays and checklists" },
      { id: "check-in", name: "Check patients in" },
      { id: "check-out", name: "Check patients out" },
      { id: "contacts", name: "Edit patient contacts" },
      { id: "override", name: "Override failed items / cancel a check-in" },
      { id: "alerts", name: "Get alerts for checklist issues" },
      { id: "export", name: "Export the stay summary (no patient details)" },
    ],
  },
  { id: "specialities", name: "Specialities" },
  { id: "locations", name: "Locations" },
  { id: "agency-books", name: "Agency Books" },
  {
    id: "agencies",
    name: "Agencies",
    customActions: [
      { id: "view", name: "View" },
      { id: "add", name: "Add" },
      { id: "edit", name: "Edit" },
      { id: "delete", name: "Delete" },
      { id: "edit-credit-limit", name: "Edit Credit Limit" },
      { id: "edit-allowed-credit-limit", name: "Edit Allowed Credit Limit" },
    ],
  },
  { id: "credit-customers", name: "Credit Customers" },
  { id: "discounts", name: "Discounts" },
  { id: "doctor-leaves", name: "Doctor Leave" },
  { id: "sms-playground", name: "SMS Playground" },
  { id: "sms-templates", name: "SMS Templates" },
  { id: "sms-activity", name: "SMS Activity", actions: ["view"] },
  {
    id: "reports",
    name: "Reports",
    customActions: REPORT_PERMISSION_ACTIONS,
  },
  { id: "api-clients", name: "API Clients" },
  { id: "knowledge-hub", name: "Knowledge Hub", actions: ["view"] },
  { id: "server-monitor", name: "Server Monitor", actions: ["view"] },
  { id: "database-seeds", name: "Database Seeds", actions: ["view"] },
  { id: "run-e2e", name: "Run End-to-end Tests", actions: ["view"] },
  {
    id: "bulk-cashier",
    name: "Bulk Cashier",
    customActions: [
      { id: "float-view", name: "Float View" },
      { id: "float-approve", name: "Float Approve" },
      { id: "bulk-cashier-dashboard", name: "Bulk Cashier" },
      { id: "float-request", name: "Float Request" },
      { id: "my-till", name: "My Till" },
    ],
  },
  { id: "float-transfers", name: "Float Transfers" },
  { id: "doctor-payments", name: "Doctor Payments" },
  { id: "accounting", name: "Accounting" },
  {
    id: "ledger",
    name: "Ledger",
    customActions: [
      { id: "view", name: "View" },
      { id: "add", name: "Add all types" },
      { id: "add-branch-income", name: "Manage Branch Income" },
      { id: "add-branch-expense", name: "Manage Branch Expense" },
      { id: "add-agency-debit-note", name: "Manage Agency Debit Note" },
      { id: "add-agency-credit-note", name: "Manage Agency Credit Note" },
      { id: "add-agency-deposit", name: "Manage Agency Deposit" },
      { id: "add-agency-withdraw", name: "Manage Agency Withdraw" },
      { id: "add-bank-deposit", name: "Add Bank Deposit" },
      { id: "add-cash-voucher", name: "Add Cash Voucher" },
      { id: "edit", name: "Edit" },
      { id: "delete", name: "Delete" },
      { id: "cancel", name: "Cancel entries" },
      { id: "cancel-bank-deposit", name: "Cancel Bank Deposits" },
      { id: "cancel-cash-voucher", name: "Cancel Cash Vouchers" },
    ],
  },
  { id: "bank-accounts", name: "Bank Accounts" },
  {
    id: "receipt-templates",
    name: "Receipt Templates",
    actions: ["view", "edit"],
  },
  { id: "receipt-manager", name: "Receipt Manager", actions: ["view"] },
  {
    id: "reconciliation",
    name: "Reconciliation",
    customActions: [
      { id: "view", name: "View" },
      { id: "submit-for-reconciliation", name: "Submit For Reconciliation" },
      { id: "approve-reconciliation", name: "Approve Reconciliation" },
      { id: "post-approved-reconciliation", name: "Post On Approved Reconciliation" },
    ],
  },
  {
    id: "approvals",
    name: "Approval Center",
    customActions: [
      { id: "view", name: "View" },
      { id: "approve-channel-cancel", name: "Approve Channel Cancellations" },
      { id: "approve-channel-refund", name: "Approve Channel Refunds" },
      { id: "approve-bank-deposit", name: "Approve Bank Deposits" },
      { id: "approve-cash-voucher", name: "Approve Cash Vouchers" },
    ],
  },
  {
    // Management app (apps/management): who may use it at all. Admins always can.
    id: "management-app",
    name: "Management App",
    customActions: [{ id: "access", name: "Sign in to Management app" }],
  },
  {
    // Ayu Studio, the desktop app: who may use it at all, whatever else they may do. Admins always can.
    id: "ayu-studio",
    name: "Ayu Studio (desktop app)",
    customActions: [{ id: "access", name: "Sign in to Ayu Studio" }],
  },
  {
    // Management app Task Manager (tasks live in the management DB; who may do what is decided here).
    id: "management-tasks",
    name: "Management App Tasks",
    customActions: [
      { id: "view", name: "Use tasks (own and assigned tasks; can be assigned tasks)" },
      { id: "create", name: "Create and assign tasks" },
      { id: "recurring", name: "Manage recurring tasks" },
      { id: "manage-all", name: "See and manage everyone's tasks" },
    ],
  },
  {
    // Management app AI assistants (Ayu). Assistants are set up in the management app;
    // a Staff assistant needs chat-staff, a Public one (e.g. patient Ayu) needs chat.
    id: "management-ai",
    name: "Management App – Ayu",
    // Each "Ayu can look up" switch also needs the person's own privilege for that data:
    // Ayu never sees more than the person asking (lib/ayu-tool-access.ts).
    customActions: [
      { id: "chat", name: "Chat with Ayu" },
      { id: "tool-room-stays", name: "Ayu can look up: room stays, checklists and room statistics" },
      { id: "tool-contacts", name: "Ayu can look up: patient contacts (phone numbers)" },
    ],
  },
  {
    // Management app Overview (apps/management) — one switch per channel-insights module.
    id: "management-overview",
    name: "Management App Overview",
    customActions: [
      { id: "revenue", name: "Revenue" },
      { id: "bookings", name: "Bookings & channel mix" },
      { id: "top-doctors", name: "Top doctors" },
      { id: "session-fill", name: "Session fill" },
      { id: "booking-behaviour", name: "Booking behaviour" },
      { id: "leakage", name: "Cancellations, no-shows & unpaid" },
      { id: "specialities", name: "Speciality demand" },
      // Served by apps/management from its own database: its pages, Overview cards and /api/studio/*
      { id: "collection-centres", name: "Collection centres (Altrumo)" },
      { id: "wellness", name: "Wellness packages and their sales (Altrumo)" },
      { id: "kpis", name: "KPIs: weekly hospital figures" },
    ],
  },
  {
    // Management app: health packages read from Altrumo (apps/management /packages).
    id: "management-packages",
    name: "Management Packages",
    customActions: [
      { id: "view", name: "View packages" },
      { id: "edit", name: "Edit packages" },
    ],
  },
  {
    // Management app reports: one switch per report (apps/management/lib/report-privileges.ts).
    id: "management-reports",
    name: "Management Reports",
    customActions: [{ id: "package-sales", name: "Package Day Sales Report" }],
  },
  {
    // Management courier drivers (apps/management): CRUD of Driver profiles + who may be
    // linked as a driver (drive). Configured on Channeling UserGroups (not UserGroup.app).
    id: "management-courier-drivers",
    name: "Management Courier Drivers",
    customActions: [
      { id: "view", name: "View drivers" },
      { id: "add", name: "Add drivers" },
      { id: "edit", name: "Edit drivers" },
      { id: "delete", name: "Deactivate drivers" },
      { id: "drive", name: "Eligible to be assigned as a courier driver" },
    ],
  },
  {
    // Management courier collection centers (apps/management /centers).
    id: "management-courier-centers",
    name: "Management Courier Centers",
    customActions: [
      { id: "view", name: "View centers" },
      { id: "add", name: "Add centers" },
      { id: "edit", name: "Edit centers" },
      { id: "delete", name: "Deactivate centers" },
    ],
  },
  {
    // Management courier routes (apps/management /courier/routes).
    id: "management-courier-routes",
    name: "Management Courier Routes",
    customActions: [
      { id: "view", name: "View routes" },
      { id: "add", name: "Add routes" },
      { id: "edit", name: "Edit routes" },
      { id: "delete", name: "Deactivate routes" },
    ],
  },
  {
    // Management courier rides (apps/management /courier/rides) — assign / cancel / reassign.
    id: "management-courier-rides",
    name: "Management Courier Rides",
    customActions: [
      { id: "view", name: "View rides" },
      { id: "add", name: "Assign rides" },
      { id: "edit", name: "Edit / reassign rides" },
      { id: "delete", name: "Cancel rides" },
    ],
  },
];

/** Extended permission actions specific to Bulk Cashier (use with customActions). */
export const BULK_CASHIER_ACTIONS = [
  { id: "float-view", name: "Float View" },
  { id: "float-approve", name: "Float Approve" },
  { id: "bulk-cashier-dashboard", name: "Bulk Cashier" },
  { id: "float-request", name: "Float Request" },
  { id: "my-till", name: "My Till" },
] as const;
