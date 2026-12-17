"use client";

import { useEffect, useState, Children } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Session } from "next-auth";
import { NavLink } from "@archmage/ui";
import {
  LayoutGrid,
  UsersRound,
  UserCircle,
  CalendarDays,
  CalendarClock,
  Tags,
  FilePlus2,
  CalendarOff,
  CalendarPlus,
  CalendarRange,
  ClipboardList,
  ClipboardCheck,
  FilePenLine,
  Moon,
  MoonStar,
  PartyPopper,
  ChevronDown,
  FoldVertical,
  UnfoldVertical,
  Clock,
  Users,
  Building2,
  CalendarHeart,
  Award,
  Stethoscope,
  Network,
  Building,
  Boxes,
  MapPin,
  Layers,
  DoorOpen,
  BarChart3,
  BookOpen,
  ScrollText,
  TabletSmartphone,
  Fingerprint,
  KeyRound,
  Wallet,
  PlayCircle,
  Cog,
  ListChecks,
  Percent,
  Banknote,
  CirclePlus,
  CircleMinus,
  FileText,
  Landmark,
  History,
  BriefcaseBusiness,
  ClipboardPenLine,
  Megaphone,
  Inbox,
  FolderOpen,
  UserCheck,
  UserPen,
  Star,
  Mail,
  FileBarChart2,
  PieChart,
  TrendingUp,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { canAccessRoute } from "@/lib/permissions";
import { userTypes } from "@archmage/shared";

function SidebarGroup({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <p className="px-3 py-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wider">
        {label}
      </p>
      {/* Module / leaf nav icons stay size-4 */}
      <div className="space-y-0.5 [&_a>svg]:!size-4 [&_a>svg]:shrink-0">{children}</div>
    </div>
  );
}

/** Collapsible nav section with a toggle and nested links (e.g. Leave). */
function SidebarCollapsible({
  label,
  icon,
  paths,
  children,
  allExpanded = false,
}: {
  label: string;
  icon: React.ReactNode;
  /** Routes that keep this section open / highlight the parent when active. */
  paths?: string[];
  children: React.ReactNode;
  /** When true, force-expand; when false, collapse unless a child route is active. */
  allExpanded?: boolean;
}) {
  const pathname = usePathname();
  const visibleChildren = Children.toArray(children).filter(Boolean);
  const isChildActive =
    paths?.some((path) => pathname === path || pathname?.startsWith(path + "/")) ?? false;

  const [open, setOpen] = useState(isChildActive);

  useEffect(() => {
    setOpen(allExpanded || isChildActive);
  }, [allExpanded, isChildActive]);

  if (visibleChildren.length === 0) return null;

  return (
    <div className="space-y-0.5">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors cursor-pointer",
          isChildActive
            ? "bg-primary/10 text-primary"
            : "text-muted-foreground hover:bg-muted hover:text-foreground"
        )}
        aria-expanded={open}
      >
        <span className="inline-flex size-5 shrink-0 items-center justify-center [&>svg]:!size-5">
          {icon}
        </span>
        <span className="flex-1 text-left">{label}</span>
        <ChevronDown
          className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")}
        />
      </button>
      {open && (
        <div className="ml-3 space-y-0.5 border-l border-primary/10 pl-1 [&_svg]:!size-4 [&_svg]:shrink-0">
          {visibleChildren}
        </div>
      )}
    </div>
  );
}

export function DesktopSidebar({ session, className }: { session: Session | null; className?: string }) {
  const userType = session?.user?.userType;
  const permissions = session?.user?.permissions;
  const [allExpanded, setAllExpanded] = useState(false);

  const hasAccess = (path: string) => {
    if (userType === userTypes.admin) return true;
    if (permissions) return canAccessRoute(permissions, path);
    return false;
  };
  return (
    <aside className={cn("fixed inset-y-0 left-0 z-50 flex w-52 flex-col border-r border-primary/20 bg-secondary overflow-hidden sm:flex", className)}>
      <div className="flex h-14 shrink-0 items-center border-b border-primary/20 bg-secondary px-3">
        <Link href="/welcome" className="flex shrink-0 items-center gap-2 text-foreground font-semibold hover:opacity-80 transition-opacity min-w-0">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <UsersRound className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex flex-col items-start">
            <span className="truncate w-full text-base leading-tight">{process.env.NEXT_PUBLIC_BRAND_NAME || 'Ruhunu'}</span>
            <span className="text-xs font-normal text-muted-foreground leading-tight">HRM</span>
          </span>
        </Link>
      </div>

      {/* overflowAnchor: expanding/collapsing a group must not shift the scroll position (browser scroll anchoring made lower groups jump). */}
      <nav
        className="scrollbar-thin flex-1 overflow-y-auto overflow-x-hidden flex flex-col gap-6 px-3 py-4 min-h-0"
        style={{ overflowAnchor: 'none' }}
      >
        <div className="space-y-0.5 [&_a>svg]:!size-5 [&_a>svg]:shrink-0">
          <NavLink href="/welcome" label="Dashboard" icon={<LayoutGrid className="size-5 shrink-0" />} />
          <button
            type="button"
            onClick={() => setAllExpanded((prev) => !prev)}
            className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors cursor-pointer hover:bg-muted hover:text-foreground"
            aria-pressed={allExpanded}
            title={allExpanded ? "Collapse all groups" : "Expand all groups"}
          >
            <span className="inline-flex size-5 shrink-0 items-center justify-center [&>svg]:!size-5">
              {allExpanded ? (
                <FoldVertical className="size-5 shrink-0" />
              ) : (
                <UnfoldVertical className="size-5 shrink-0" />
              )}
            </span>
            <span className="flex-1 text-left">
              {allExpanded ? "Collapse all" : "Expand all"}
            </span>
          </button>
        </div>
        {(hasAccess('/attendance') ||
          hasAccess('/rfid-attendance') ||
          hasAccess('/attendance-corrections') ||
          hasAccess('/attendance-daily') ||
          hasAccess('/fingerprint-verification') ||
          hasAccess('/attendance-devices') ||
          hasAccess('/attendance-summary') ||
          hasAccess('/attendance-logs')) && (
          <SidebarGroup label="Staff Attendance">
            <SidebarCollapsible
              label="Attendance"
              icon={<Fingerprint className="h-5 w-5" />}
              paths={[
                '/attendance',
                '/rfid-attendance',
                '/attendance-daily',
                '/fingerprint-verification',
                '/attendance-devices',
                '/attendance-corrections',
                '/attendance-summary',
                '/attendance-logs'
              ]}
              allExpanded={allExpanded}
            >
              {hasAccess('/attendance') && (
                <NavLink
                  href="/attendance"
                  label="Guide"
                  icon={<BookOpen className="h-5 w-5" />}
                />
              )}
              {hasAccess('/rfid-attendance') && (
                <NavLink
                  href="/rfid-attendance"
                  label="RFID Attendance"
                  icon={<Fingerprint className="h-5 w-5" />}
                />
              )}
              {hasAccess('/attendance-daily') && (
                <NavLink
                  href="/attendance-daily"
                  label="Daily Attendance"
                  icon={<ClipboardList className="h-5 w-5" />}
                />
              )}
              {hasAccess('/fingerprint-verification') && (
                <NavLink
                  href="/fingerprint-verification"
                  label="Fingerprint Verification"
                  icon={<Fingerprint className="h-5 w-5" />}
                />
              )}
              {hasAccess('/attendance-devices') && (
                <NavLink
                  href="/attendance-devices"
                  label="Devices"
                  icon={<TabletSmartphone className="h-5 w-5" />}
                />
              )}
              {hasAccess('/attendance-corrections') && (
                <NavLink
                  href="/attendance-corrections"
                  label="Corrections"
                  icon={<FilePenLine className="h-5 w-5" />}
                />
              )}
              {hasAccess('/attendance-summary') && (
                <NavLink
                  href="/attendance-summary"
                  label="Summary"
                  icon={<BarChart3 className="h-5 w-5" />}
                />
              )}
              {hasAccess('/attendance-logs') && (
                <NavLink
                  href="/attendance-logs"
                  label="Logs"
                  icon={<ScrollText className="h-5 w-5" />}
                />
              )}
            </SidebarCollapsible>
          </SidebarGroup>
        )}
        {(hasAccess('/leave') ||
          hasAccess('/leave-types') ||
          hasAccess('/leave-entitlement') ||
          hasAccess('/leave-application') ||
          hasAccess('/leave-management')) && (
          <SidebarGroup label="Leave Management">
            <SidebarCollapsible
              label="Leave"
              icon={<CalendarDays className="h-5 w-5" />}
              paths={[
                '/leave',
                '/leave-types',
                '/leave-entitlement',
                '/leave-application',
                '/leave-management'
              ]}
              allExpanded={allExpanded}
            >
              {(hasAccess('/leave') ||
                hasAccess('/leave-types') ||
                hasAccess('/leave-entitlement') ||
                hasAccess('/leave-application') ||
                hasAccess('/leave-management')) && (
                <NavLink
                  href="/leave"
                  label="Guide"
                  icon={<BookOpen className="h-5 w-5" />}
                />
              )}
              {hasAccess('/leave-types') && (
                <NavLink
                  href="/leave-types"
                  label="Types"
                  icon={<Tags className="h-5 w-5" />}
                />
              )}
              {hasAccess('/leave-entitlement') && (
                <NavLink
                  href="/leave-entitlement"
                  label="Entitlement"
                  icon={<CalendarDays className="h-5 w-5" />}
                />
              )}
              {hasAccess('/leave-application') && (
                <NavLink
                  href="/leave-application"
                  label="Application"
                  icon={<FilePlus2 className="h-5 w-5" />}
                />
              )}
              {hasAccess('/leave-management') && (
                <NavLink
                  href="/leave-management"
                  label="Management"
                  icon={<CalendarClock className="h-5 w-5" />}
                />
              )}
            </SidebarCollapsible>
          </SidebarGroup>
        )}
        {(hasAccess('/roster-shifts') ||
          hasAccess('/shift-roster') ||
          hasAccess('/shift-types') ||
          hasAccess('/shift-assignment') ||
          hasAccess('/duty-roster') ||
          hasAccess('/roster-amendments') ||
          hasAccess('/night-shifts') ||
          hasAccess('/overnight-shifts') ||
          hasAccess('/public-holiday-shifts')) && (
          <SidebarGroup label="Roster & Shifts">
            <SidebarCollapsible
              label="Roster & Shifts"
              icon={<CalendarRange className="h-5 w-5" />}
              paths={[
                '/roster-shifts',
                '/shift-roster',
                '/shift-types',
                '/shift-assignment',
                '/duty-roster',
                '/roster-amendments',
                '/night-shifts',
                '/overnight-shifts',
                '/public-holiday-shifts'
              ]}
              allExpanded={allExpanded}
            >
              {hasAccess('/roster-shifts') && (
                <NavLink
                  href="/roster-shifts"
                  label="Guide"
                  icon={<BookOpen className="h-5 w-5" />}
                />
              )}
              {hasAccess('/shift-roster') && (
                <NavLink
                  href="/shift-roster"
                  label="Shift Roster"
                  icon={<CalendarRange className="h-5 w-5" />}
                />
              )}
              {hasAccess('/shift-types') && (
                <NavLink
                  href="/shift-types"
                  label="Shift Types"
                  icon={<Tags className="h-5 w-5" />}
                />
              )}
              {hasAccess('/shift-assignment') && (
                <NavLink
                  href="/shift-assignment"
                  label="Shift Assignment"
                  icon={<ClipboardList className="h-5 w-5" />}
                />
              )}
              {hasAccess('/duty-roster') && (
                <NavLink
                  href="/duty-roster"
                  label="Duty Roster"
                  icon={<ClipboardCheck className="h-5 w-5" />}
                />
              )}
              {hasAccess('/roster-amendments') && (
                <NavLink
                  href="/roster-amendments"
                  label="Roster Amendments"
                  icon={<FilePenLine className="h-5 w-5" />}
                />
              )}
              {hasAccess('/night-shifts') && (
                <NavLink
                  href="/night-shifts"
                  label="Night Shifts"
                  icon={<Moon className="h-5 w-5" />}
                />
              )}
              {hasAccess('/overnight-shifts') && (
                <NavLink
                  href="/overnight-shifts"
                  label="Overnight Shifts"
                  icon={<MoonStar className="h-5 w-5" />}
                />
              )}
              {hasAccess('/public-holiday-shifts') && (
                <NavLink
                  href="/public-holiday-shifts"
                  label="Public Holiday Shifts"
                  icon={<PartyPopper className="h-5 w-5" />}
                />
              )}
            </SidebarCollapsible>
          </SidebarGroup>
        )}
        {(hasAccess('/overtime-extra-duty') ||
          hasAccess('/overtime-night') ||
          hasAccess('/overtime-overnight') ||
          hasAccess('/overtime-extra-time') ||
          hasAccess('/overtime-day-off-ph-shift') ||
          hasAccess('/overtime-extra-shift-normal') ||
          hasAccess('/overtime-requests')) && (
          <SidebarGroup label="Overtime Management">
            <SidebarCollapsible
              label="Overtime"
              icon={<Clock className="h-5 w-5" />}
              paths={["/overtime-extra-duty", "/overtime-night", "/overtime-overnight", "/overtime-extra-time", "/overtime-day-off-ph-shift", "/overtime-extra-shift-normal", "/overtime-requests"]}
              allExpanded={allExpanded}
            >
              {hasAccess("/overtime-extra-duty") && (
                <NavLink href="/overtime-extra-duty" label="Extra Duty OT" icon={<FilePlus2 className="h-5 w-5" />} />
              )}
              {hasAccess("/overtime-night") && (
                <NavLink href="/overtime-night" label="Night OT" icon={<Moon className="h-5 w-5" />} />
              )}
              {hasAccess("/overtime-overnight") && (
                <NavLink href="/overtime-overnight" label="Overnight OT" icon={<MoonStar className="h-5 w-5" />} />
              )}
              {hasAccess("/overtime-extra-time") && (
                <NavLink href="/overtime-extra-time" label="Extra Time" icon={<FilePlus2 className="h-5 w-5" />} />
              )}
              {hasAccess("/overtime-day-off-ph-shift") && (
                <NavLink href="/overtime-day-off-ph-shift" label="Day Off / PH Shift" icon={<CalendarOff className="h-5 w-5" />} />
              )}
              {hasAccess("/overtime-extra-shift-normal") && (
                <NavLink href="/overtime-extra-shift-normal" label="Extra Shift Normal" icon={<CalendarPlus className="h-5 w-5" />} />
              )}
              {hasAccess("/overtime-requests") && (
                <NavLink href="/overtime-requests" label="OT Requests" icon={<Clock className="h-5 w-5" />} />
              )}
            </SidebarCollapsible>
          </SidebarGroup>
        )}
        {(hasAccess('/payroll') ||
          hasAccess('/salary-generation') ||
          hasAccess('/salary-processing') ||
          hasAccess('/assign-paysheet-component') ||
          hasAccess('/bulk-assign-paysheet-component') ||
          hasAccess('/performance-allowance') ||
          hasAccess('/loans-advances') ||
          hasAccess('/salary-structures') ||
          hasAccess('/allowances') ||
          hasAccess('/deductions') ||
          hasAccess('/payslips') ||
          hasAccess('/bank-transfer-file') ||
          hasAccess('/salary-history')) && (
          <SidebarGroup label="Payroll">
            <SidebarCollapsible
              label="Payroll"
              icon={<Wallet className="h-5 w-5" />}
              paths={[
                '/payroll',
                '/salary-structures',
                '/allowances',
                '/deductions',
                '/assign-paysheet-component',
                '/bulk-assign-paysheet-component',
                '/performance-allowance',
                '/loans-advances',
                '/salary-generation',
                '/salary-processing',
                '/payslips',
                '/bank-transfer-file',
                '/salary-history'
              ]}
              allExpanded={allExpanded}
            >
              {hasAccess('/payroll') && (
                <NavLink
                  href="/payroll"
                  label="Guide"
                  icon={<BookOpen className="h-5 w-5" />}
                />
              )}
              {hasAccess('/salary-structures') && (
                <NavLink
                  href="/salary-structures"
                  label="Salary Structures"
                  icon={<Layers className="h-5 w-5" />}
                />
              )}
              {hasAccess('/allowances') && (
                <NavLink
                  href="/allowances"
                  label="Allowances"
                  icon={<CirclePlus className="h-5 w-5" />}
                />
              )}
              {hasAccess('/deductions') && (
                <NavLink
                  href="/deductions"
                  label="Deductions"
                  icon={<CircleMinus className="h-5 w-5" />}
                />
              )}
              {hasAccess('/assign-paysheet-component') && (
                <NavLink
                  href="/assign-paysheet-component"
                  label="Assign Paysheet Component"
                  icon={<ListChecks className="h-5 w-5" />}
                />
              )}
              {hasAccess('/bulk-assign-paysheet-component') && (
                <NavLink
                  href="/bulk-assign-paysheet-component"
                  label="Bulk assign paysheet component"
                  icon={<Users className="h-5 w-5" />}
                />
              )}
              {hasAccess('/performance-allowance') && (
                <NavLink
                  href="/performance-allowance"
                  label="Performance Allowance"
                  icon={<Percent className="h-5 w-5" />}
                />
              )}
              {hasAccess('/loans-advances') && (
                <NavLink
                  href="/loans-advances"
                  label="Loans & Advances"
                  icon={<Banknote className="h-5 w-5" />}
                />
              )}
              {hasAccess('/salary-generation') && (
                <NavLink
                  href="/salary-generation"
                  label="Salary Generation"
                  icon={<PlayCircle className="h-5 w-5" />}
                />
              )}
              {hasAccess('/salary-processing') && (
                <NavLink
                  href="/salary-processing"
                  label="Salary Processing"
                  icon={<Cog className="h-5 w-5" />}
                />
              )}
              {hasAccess('/payslips') && (
                <NavLink
                  href="/payslips"
                  label="Payslips"
                  icon={<FileText className="h-5 w-5" />}
                />
              )}
              {hasAccess('/bank-transfer-file') && (
                <NavLink
                  href="/bank-transfer-file"
                  label="Bank Transfer File"
                  icon={<Landmark className="h-5 w-5" />}
                />
              )}
              {hasAccess('/salary-history') && (
                <NavLink
                  href="/salary-history"
                  label="Salary History"
                  icon={<History className="h-5 w-5" />}
                />
              )}
            </SidebarCollapsible>
          </SidebarGroup>
        )}
        {hasAccess('/reports') && (
          <SidebarGroup label="Reports">
            <SidebarCollapsible
              label="Reports"
              icon={<FileBarChart2 className="h-5 w-5" />}
              paths={[
                '/reports',
                '/reports/department',
                '/reports/staff',
                '/reports/attendance',
                '/reports/payroll',
                '/reports/overtime',
                '/reports/leave',
                '/reports/statistical'
              ]}
              allExpanded={allExpanded}
            >
              <NavLink
                href="/reports/department"
                label="Department Reports"
                icon={<Building2 className="h-5 w-5" />}
              />
              <NavLink
                href="/reports"
                label="All Reports"
                icon={<PieChart className="h-5 w-5" />}
              />
            </SidebarCollapsible>
          </SidebarGroup>
        )}
        {(hasAccess('/vacancy-requests') ||
          hasAccess('/job-posts') ||
          hasAccess('/resume-bank') ||
          hasAccess('/applications') ||
          hasAccess('/shortlisting') ||
          hasAccess('/interview-schedule') ||
          hasAccess('/evaluation') ||
          hasAccess('/appointment-letters')) && (
          <SidebarGroup label="Recruitment">
            <SidebarCollapsible
              label="Recruitment"
              icon={<BriefcaseBusiness className="h-5 w-5" />}
              paths={[
                '/vacancy-requests',
                '/job-posts',
                '/resume-bank',
                '/applications',
                '/shortlisting',
                '/interview-schedule',
                '/evaluation',
                '/appointment-letters'
              ]}
              allExpanded={allExpanded}
            >
              {hasAccess('/vacancy-requests') && (
                <NavLink
                  href="/vacancy-requests"
                  label="Vacancy Requests"
                  icon={<ClipboardPenLine className="h-5 w-5" />}
                />
              )}
              {hasAccess('/job-posts') && (
                <NavLink
                  href="/job-posts"
                  label="Job Posts"
                  icon={<Megaphone className="h-5 w-5" />}
                />
              )}
              {hasAccess('/resume-bank') && (
                <NavLink
                  href="/resume-bank"
                  label="Resume Bank"
                  icon={<FolderOpen className="h-5 w-5" />}
                />
              )}
              {hasAccess('/applications') && (
                <NavLink
                  href="/applications"
                  label="Applications"
                  icon={<Inbox className="h-5 w-5" />}
                />
              )}
              {hasAccess('/shortlisting') && (
                <NavLink
                  href="/shortlisting"
                  label="Shortlisting"
                  icon={<UserCheck className="h-5 w-5" />}
                />
              )}
              {hasAccess('/interview-schedule') && (
                <NavLink
                  href="/interview-schedule"
                  label="Interview Schedule"
                  icon={<CalendarClock className="h-5 w-5" />}
                />
              )}
              {hasAccess('/evaluation') && (
                <NavLink
                  href="/evaluation"
                  label="Evaluation"
                  icon={<Star className="h-5 w-5" />}
                />
              )}
              {hasAccess('/appointment-letters') && (
                <NavLink
                  href="/appointment-letters"
                  label="Appointment Letters"
                  icon={<Mail className="h-5 w-5" />}
                />
              )}
            </SidebarCollapsible>
          </SidebarGroup>
        )}
        {(hasAccess('/performance-evaluations') ||
          hasAccess('/probation-reviews') ||
          hasAccess('/confirmation-reviews') ||
          hasAccess('/promotions')) && (
          <SidebarGroup label="Performance">
            <SidebarCollapsible
              label="Performance"
              icon={<Award className="h-5 w-5" />}
              paths={[
                '/performance-evaluations',
                '/probation-reviews',
                '/confirmation-reviews',
                '/promotions'
              ]}
              allExpanded={allExpanded}
            >
              {hasAccess('/performance-evaluations') && (
                <NavLink
                  href="/performance-evaluations"
                  label="Evaluations"
                  icon={<ClipboardCheck className="h-5 w-5" />}
                />
              )}
              {hasAccess('/probation-reviews') && (
                <NavLink
                  href="/probation-reviews"
                  label="Probation Reviews"
                  icon={<ClipboardList className="h-5 w-5" />}
                />
              )}
              {hasAccess('/confirmation-reviews') && (
                <NavLink
                  href="/confirmation-reviews"
                  label="Confirmation Reviews"
                  icon={<UserCheck className="h-5 w-5" />}
                />
              )}
              {hasAccess('/promotions') && (
                <NavLink
                  href="/promotions"
                  label="Promotions"
                  icon={<TrendingUp className="h-5 w-5" />}
                />
              )}
            </SidebarCollapsible>
          </SidebarGroup>
        )}
        {(hasAccess('/user-groups') ||
          hasAccess('/users') ||
          hasAccess('/api-clients') ||
          hasAccess('/staff')) && (
          <SidebarGroup label="Administration">
            {hasAccess('/user-groups') && (
              <NavLink href="/user-groups" label="User Groups" icon={<Users className="h-5 w-5" />} />
            )}
            {hasAccess('/users') && (
              <NavLink href="/users" label="Users" icon={<UsersRound className="h-5 w-5" />} />
            )}
            {hasAccess('/api-clients') && (
              <NavLink
                href="/api-clients"
                label="API Clients"
                icon={<KeyRound className="h-5 w-5" />}
              />
            )}
            {hasAccess("/staff") && <NavLink href="/staff" label="Staff" icon={<UserCircle className="h-5 w-5" />} />}
          </SidebarGroup>
        )}
        {(hasAccess('/holiday-calendar') ||
          hasAccess('/designations') ||
          hasAccess('/staff-grades') ||
          hasAccess('/staff-categories') ||
          hasAccess('/staff-specialities') ||
          hasAccess('/change-staff') ||
          hasAccess('/manage-rosters') ||
          hasAccess('/paysheet-components') ||
          hasAccess('/hrm-variables') ||
          hasAccess('/salary-cycles')) && (
          <SidebarGroup label="HR Administration">
            <SidebarCollapsible
              label="HR Administration"
              icon={<Building2 className="h-5 w-5" />}
              paths={[
                '/holiday-calendar',
                '/designations',
                '/staff-grades',
                '/staff-categories',
                '/staff-specialities',
                '/change-staff',
                '/manage-rosters',
                '/paysheet-components',
                '/hrm-variables',
                '/salary-cycles'
              ]}
              allExpanded={allExpanded}
            >
              {hasAccess('/holiday-calendar') && (
                <NavLink
                  href="/holiday-calendar"
                  label="Holiday Calendar"
                  icon={<CalendarHeart className="h-5 w-5" />}
                />
              )}
              {hasAccess('/designations') && (
                <NavLink
                  href="/designations"
                  label="Designations"
                  icon={<Tags className="h-5 w-5" />}
                />
              )}
              {hasAccess('/staff-grades') && (
                <NavLink
                  href="/staff-grades"
                  label="Area / Staff Grade"
                  icon={<Award className="h-5 w-5" />}
                />
              )}
              {hasAccess('/staff-categories') && (
                <NavLink
                  href="/staff-categories"
                  label="Staff Categories"
                  icon={<Layers className="h-5 w-5" />}
                />
              )}
              {hasAccess('/staff-specialities') && (
                <NavLink
                  href="/staff-specialities"
                  label="Staff Specialities"
                  icon={<Stethoscope className="h-5 w-5" />}
                />
              )}
              {hasAccess('/change-staff') && (
                <NavLink
                  href="/change-staff"
                  label="Change Staff"
                  icon={<UserPen className="h-5 w-5" />}
                />
              )}
              {hasAccess('/manage-rosters') && (
                <NavLink
                  href="/manage-rosters"
                  label="Manage Rosters"
                  icon={<ClipboardList className="h-5 w-5" />}
                />
              )}
              {hasAccess('/paysheet-components') && (
                <NavLink
                  href="/paysheet-components"
                  label="Paysheet Components"
                  icon={<ListChecks className="h-5 w-5" />}
                />
              )}
              {hasAccess('/hrm-variables') && (
                <NavLink
                  href="/hrm-variables"
                  label="HRM Variable (EPF/ETF/PAYE)"
                  icon={<Percent className="h-5 w-5" />}
                />
              )}
              {hasAccess('/salary-cycles') && (
                <NavLink
                  href="/salary-cycles"
                  label="Salary Cycle"
                  icon={<CalendarRange className="h-5 w-5" />}
                />
              )}
            </SidebarCollapsible>
          </SidebarGroup>
        )}
        {(hasAccess('/departments') ||
          hasAccess('/units') ||
          hasAccess('/locations') ||
          hasAccess('/zones') ||
          hasAccess('/rooms')) && (
          <SidebarGroup label="Organization">
            <SidebarCollapsible
              label="Organization"
              icon={<Network className="h-5 w-5" />}
              paths={[
                '/departments',
                '/units',
                '/locations',
                '/zones',
                '/rooms'
              ]}
              allExpanded={allExpanded}
            >
              {hasAccess('/departments') && (
                <NavLink
                  href="/departments"
                  label="Departments"
                  icon={<Building className="h-5 w-5" />}
                />
              )}
              {hasAccess('/units') && (
                <NavLink
                  href="/units"
                  label="Units"
                  icon={<Boxes className="h-5 w-5" />}
                />
              )}
              {hasAccess('/locations') && (
                <NavLink
                  href="/locations"
                  label="Locations"
                  icon={<MapPin className="h-5 w-5" />}
                />
              )}
              {hasAccess('/zones') && (
                <NavLink
                  href="/zones"
                  label="Zones"
                  icon={<Layers className="h-5 w-5" />}
                />
              )}
              {hasAccess('/rooms') && (
                <NavLink
                  href="/rooms"
                  label="Rooms"
                  icon={<DoorOpen className="h-5 w-5" />}
                />
              )}
            </SidebarCollapsible>
          </SidebarGroup>
        )}
        {hasAccess('/timeframe-policy') && (
          <SidebarGroup label="Settings">
            <SidebarCollapsible
              label="Settings"
              icon={<Cog className="h-5 w-5" />}
              paths={['/timeframe-policy']}
              allExpanded={allExpanded}
            >
              <NavLink
                href="/timeframe-policy"
                label="Timeframe Policy"
                icon={<Clock className="h-5 w-5" />}
              />
            </SidebarCollapsible>
          </SidebarGroup>
        )}
      </nav>

      <div className="shrink-0 border-t border-primary/20 bg-secondary px-3 py-3">
        <p className="text-muted-foreground text-xs">{process.env.NEXT_PUBLIC_APP_VERSION ?? "1.0.0"}</p>
      </div>
    </aside>
  );
}
