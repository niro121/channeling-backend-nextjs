'use client';

import React from 'react';
import Link from 'next/link';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@archmage/ui';
import { usePathname } from 'next/navigation';

const PATH_NAMES = [
  { path: 'welcome', name: 'Dashboard' },
  { path: 'employees', name: 'Employees' },
  { path: 'departments', name: 'Departments' },
  { path: 'positions', name: 'Positions' },
  { path: 'leave-requests', name: 'Leave Requests' },
  { path: 'leave', name: 'Leave Guide' },
  { path: 'leave-types', name: 'Leave Types' },
  { path: 'leave-entitlement', name: 'Leave Entitlement' },
  { path: 'leave-management', name: 'Leave Management' },
  { path: 'leave-application', name: 'Leave Application' },
  { path: 'overtime-requests', name: 'OT Requests' },
  { path: 'overtime-extra-duty', name: 'Extra Duty OT' },
  { path: 'overtime-night', name: 'Night OT' },
  { path: 'overtime-overnight', name: 'Overnight OT' },
  { path: 'overtime-extra-time', name: 'Extra Time Forms' },
  { path: 'overtime-day-off-ph-shift', name: 'Day Off / PH Shift' },
  { path: 'overtime-extra-shift-normal', name: 'Extra Shift Normal' },
  { path: 'roster-shifts', name: 'Roster & Shifts Guide' },
  { path: 'shift-roster', name: 'Shift Roster' },
  { path: 'shift-types', name: 'Shift Types' },
  { path: 'shift-assignment', name: 'Shift Assignment' },
  { path: 'duty-roster', name: 'Duty Roster' },
  { path: 'roster-amendments', name: 'Roster Amendments' },
  { path: 'night-shifts', name: 'Night Shifts' },
  { path: 'overnight-shifts', name: 'Overnight Shifts' },
  { path: 'public-holiday-shifts', name: 'Public Holiday Shifts' },
  { path: 'holiday-calendar', name: 'Holiday Calendar' },
  { path: 'designations', name: 'Designations' },
  { path: 'staff-grades', name: 'Area / Staff Grade' },
  { path: 'staff-categories', name: 'Staff Categories' },
  { path: 'staff-specialities', name: 'Staff Specialities' },
  { path: 'manage-rosters', name: 'Manage Rosters' },
  { path: 'paysheet-components', name: 'Paysheet Components' },
  { path: 'hrm-variables', name: 'HRM Variable (EPF/ETF/PAYE)' },
  { path: 'salary-cycles', name: 'Salary Cycle' },
  { path: 'timeframe-policy', name: 'Timeframe Policy' },
  { path: 'attendance', name: 'Attendance Guide' },
  { path: 'rfid-attendance', name: 'RFID Attendance' },
  { path: 'attendance-corrections', name: 'Corrections' },
  { path: 'attendance-daily', name: 'Daily Attendance' },
  { path: 'fingerprint-verification', name: 'Fingerprint Verification' },
  { path: 'attendance-devices', name: 'Devices' },
  { path: 'attendance-summary', name: 'Attendance Summary' },
  { path: 'attendance-logs', name: 'Attendance Log' },
  { path: 'payroll', name: 'Payroll Guide' },
  { path: 'salary-generation', name: 'Salary Generation' },
  { path: 'salary-processing', name: 'Salary Processing' },
  { path: 'assign-paysheet-component', name: 'Assign Paysheet Component' },
  { path: 'bulk-assign-paysheet-component', name: 'Bulk assign paysheet component' },
  { path: 'performance-allowance', name: 'Performance Allowance' },
  { path: 'loans-advances', name: 'Loans & Advances' },
  { path: 'salary-structures', name: 'Salary Structures' },
  { path: 'allowances', name: 'Allowances' },
  { path: 'deductions', name: 'Deductions' },
  { path: 'payslips', name: 'Payslips' },
  { path: 'bank-transfer-file', name: 'Bank Transfer File' },
  { path: 'salary-history', name: 'Salary History' },
  { path: 'performance-evaluations', name: 'Performance Evaluations' },
  { path: 'probation-reviews', name: 'Probation Reviews' },
  { path: 'confirmation-reviews', name: 'Confirmation Reviews' },
  { path: 'promotions', name: 'Promotions' },
  { path: 'reports', name: 'Reports' },
  { path: 'department', name: 'Department Reports' },
  { path: 'statistical', name: 'Statistical Reports' },
  { path: 'users', name: 'Users' },
  { path: 'user-groups', name: 'User Groups' },
  { path: 'admin', name: 'Admin' },
  { path: 'monitor', name: 'Server Monitor' },
  { path: 'account', name: 'Account' },
  { path: 'add', name: 'Add' },
  { path: 'add-lieu', name: 'Add Lieu' },
  { path: 'edit', name: 'Edit' },
  { path: 'unauthorized-access', name: 'Unauthorized' },
];

function isDynamicId(segment: string): boolean {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) return true;
  if (/^[0-9a-f]{24}$/i.test(segment)) return true;
  if (/^\d+$/.test(segment)) return true;
  return false;
}

function formatSegment(segment: string): string {
  const mapped = PATH_NAMES.find((item) => item.path === segment);
  if (mapped) return mapped.name;
  if (isDynamicId(segment)) return 'Details';
  return segment.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

export default function DashboardBreadcrumb() {
  const pathname = usePathname();
  const pathNames = pathname.split('/').filter(Boolean);

  return (
    <Breadcrumb className="hidden md:block min-w-0 flex-1">
      <BreadcrumbList className="flex flex-nowrap items-center gap-1.5 sm:gap-2 truncate">
        <BreadcrumbItem>
          <BreadcrumbLink asChild><Link href="/welcome">Dashboard</Link></BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        {pathNames.map((link, index) => {
          const isLast = index === pathNames.length - 1;
          const isId = isDynamicId(link);
          const href = '/' + pathNames.slice(0, index + 1).join('/');
          return (
            <React.Fragment key={link}>
              <BreadcrumbItem className="flex flex-nowrap items-center gap-1.5 sm:gap-2">
                {isLast || isId ? (
                  <BreadcrumbPage className={isLast ? 'font-semibold text-foreground truncate' : 'truncate'}>
                    {formatSegment(link)}
                  </BreadcrumbPage>
                ) : (
                  <BreadcrumbLink asChild>
                    <Link href={href} className="cursor-pointer transition-colors hover:text-foreground truncate">{formatSegment(link)}</Link>
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
              {!isLast && <BreadcrumbSeparator />}
            </React.Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
