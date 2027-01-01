import prisma from '@/lib/prisma';

/**
 * Snapshot used when Night / Overnight (and similar) create a RosterAllocation
 * without a place picker. Prefer Manage Roster department, then employment.
 */
export type StaffDutyPlaceSnapshot = {
  staffCode: string;
  staffName: string;
  /** Display / filter snapshot for RosterAllocation.department */
  department: string;
  /** Preferred duty place FK (home roster dept, else employment). */
  dutyLocationDepartmentId: string | null;
  unit: string;
  roster: string;
};

function parseInstitutionId(value: string | null | undefined): number | null {
  if (!value?.trim()) return null;
  if (value === 'ruhunu_hospitals') return 0;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 3 ? parsed : null;
}

/**
 * Resolve staff identity + preferred duty department for modules that do not
 * collect place on their own form (Night / Overnight Add).
 */
export async function resolveStaffDutyPlaceSnapshot(
  staffId: string
): Promise<StaffDutyPlaceSnapshot | null> {
  const [staff, departments, manageRosters] = await Promise.all([
    prisma.staff.findUnique({
      where: { id: staffId },
      select: {
        code: true,
        name: true,
        employmentDetails: true,
        shiftAssignments: {
          where: { status: 'active' },
          select: {
            department: true,
            unit: true,
            manageRoster: {
              select: { departmentId: true, code: true, name: true }
            }
          },
          take: 1,
          orderBy: { effectiveFrom: 'desc' }
        }
      }
    }),
    prisma.department.findMany({
      where: { status: 1 },
      select: { id: true, name: true, institution: true }
    }),
    prisma.manageRoster.findMany({
      select: { code: true, name: true, departmentId: true }
    })
  ]);

  if (!staff) return null;

  const departmentById = new Map(departments.map((d) => [d.id, d] as const));
  const departmentsByNameInstitution = new Map(
    departments.map(
      (d) => [`${d.institution}::${d.name.trim().toLowerCase()}`, d] as const
    )
  );
  const manageRosterByCode = new Map(
    manageRosters.map((r) => [r.code.trim().toUpperCase(), r] as const)
  );
  const manageRosterByName = new Map(
    manageRosters.map((r) => [r.name.trim().toLowerCase(), r] as const)
  );

  const employment = (
    staff.employmentDetails as {
      employment?: {
        institution?: string;
        department?: string;
        roster?: string;
      };
    } | null
  )?.employment;

  const employmentInstitutionNum = parseInstitutionId(employment?.institution);
  const rawWorkingDept = employment?.department?.trim() || '';
  const workingById = rawWorkingDept
    ? departmentById.get(rawWorkingDept)
    : undefined;
  const workingByName =
    !workingById && rawWorkingDept && employmentInstitutionNum != null
      ? departmentsByNameInstitution.get(
          `${employmentInstitutionNum}::${rawWorkingDept.toLowerCase()}`
        )
      : undefined;
  const workingDept = workingById || workingByName;

  const assignment = staff.shiftAssignments[0];
  const employmentRosterKey = employment?.roster?.trim() || '';
  const employmentManageRoster = employmentRosterKey
    ? manageRosterByCode.get(employmentRosterKey.toUpperCase()) ||
      manageRosterByName.get(employmentRosterKey.toLowerCase())
    : undefined;

  const rosterDeptIdRaw =
    assignment?.manageRoster?.departmentId?.trim() ||
    assignment?.department?.trim() ||
    employmentManageRoster?.departmentId?.trim() ||
    '';
  const rosterDeptRow = rosterDeptIdRaw
    ? departmentById.get(rosterDeptIdRaw) ||
      (employmentInstitutionNum != null
        ? departmentsByNameInstitution.get(
            `${employmentInstitutionNum}::${rosterDeptIdRaw.toLowerCase()}`
          )
        : undefined)
    : undefined;

  const placeDept = rosterDeptRow || workingDept;
  const rosterLabel =
    assignment?.manageRoster?.code ||
    employmentManageRoster?.code ||
    employmentRosterKey ||
    '';

  return {
    staffCode: staff.code ?? '',
    staffName: staff.name ?? '',
    department: placeDept?.name || placeDept?.id || '',
    dutyLocationDepartmentId: placeDept?.id || null,
    unit: '',
    roster: rosterLabel
  };
}
