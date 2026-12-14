import { describe, expect, it } from 'vitest';
import type { Permissions } from '@archmage/shared';
import { hasPermission } from '@/lib/permissions';
import {
  ATTENDANCE_EDITOR_GRANTS,
  ATTENDANCE_MUTATION_CAPABILITIES,
  ATTENDANCE_VIEW_CAPABILITIES,
  ATTENDANCE_VIEW_ONLY_GRANTS,
  attendanceGrantsAllow
} from '@/lib/attendance-permission-matrix';

function asPermissions(
  grants: typeof ATTENDANCE_VIEW_ONLY_GRANTS
): Permissions {
  return { attendance: { ...grants } } as Permissions;
}

describe('attendance permission matrix (non-admin smoke)', () => {
  it('denies mutating grants for view-only', () => {
    for (const cap of ATTENDANCE_MUTATION_CAPABILITIES) {
      expect(
        attendanceGrantsAllow(ATTENDANCE_VIEW_ONLY_GRANTS, cap.required),
        `${cap.id} should be denied for view-only`
      ).toBe(false);
      expect(
        hasPermission(
          asPermissions(ATTENDANCE_VIEW_ONLY_GRANTS),
          'attendance',
          cap.required
        )
      ).toBe(false);
    }
  });

  it('allows mutating grants for editor persona', () => {
    for (const cap of ATTENDANCE_MUTATION_CAPABILITIES) {
      expect(
        attendanceGrantsAllow(ATTENDANCE_EDITOR_GRANTS, cap.required),
        `${cap.id} should be allowed for editor`
      ).toBe(true);
      expect(
        hasPermission(
          asPermissions(ATTENDANCE_EDITOR_GRANTS),
          'attendance',
          cap.required
        )
      ).toBe(true);
    }
  });

  it('keeps view grants for view-only and editor', () => {
    for (const cap of ATTENDANCE_VIEW_CAPABILITIES) {
      expect(
        hasPermission(
          asPermissions(ATTENDANCE_VIEW_ONLY_GRANTS),
          'attendance',
          cap.required
        )
      ).toBe(true);
      expect(
        hasPermission(
          asPermissions(ATTENDANCE_EDITOR_GRANTS),
          'attendance',
          cap.required
        )
      ).toBe(true);
    }
  });

  it('blocks confirm and correction approve without edit', () => {
    const viewOnly = asPermissions(ATTENDANCE_VIEW_ONLY_GRANTS);
    expect(hasPermission(viewOnly, 'attendance', 'edit')).toBe(false);
    expect(hasPermission(viewOnly, 'attendance', 'add')).toBe(false);
  });
});
