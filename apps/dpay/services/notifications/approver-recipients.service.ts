import 'server-only';

import { authPrisma } from '@archmage/db-auth';
import type { Permissions } from '@archmage/shared';
import { dpayUserGroupAppFilter } from '@/lib/dpay-user-group-scope';
import { userTypes } from '@/lib/roles';
import { createNotification } from '@/services/notification.service';
import type { NotificationCreateInput } from '@/types/notification';

/**
 * Active DPAY users who can approve a given approvals.* action, plus admins.
 * Excludes the requester so they never notify themselves.
 */
export async function getUsersWithApprovePermission(
  action: string,
  excludeUserId: string
): Promise<string[]> {
  const groups = await authPrisma.userGroup.findMany({
    where: { status: 1, ...dpayUserGroupAppFilter },
    select: { id: true, permissions: true },
  });

  const groupIds = groups
    .filter((g) => {
      const p = g.permissions as Permissions | null;
      return p?.approvals?.[action] === true;
    })
    .map((g) => g.id);

  const users = await authPrisma.user.findMany({
    where: {
      status: 1,
      OR: [
        { userType: userTypes.admin },
        ...(groupIds.length > 0 ? [{ userGroupId: { in: groupIds } }] : []),
      ],
    },
    select: { id: true },
  });

  return [...new Set(users.map((u) => u.id).filter((id) => id !== excludeUserId))];
}

export async function notifyUsers(
  userIds: string[],
  input: Omit<NotificationCreateInput, 'userId'>
): Promise<void> {
  if (userIds.length === 0) return;
  await Promise.all(
    userIds.map((userId) =>
      createNotification({
        userId,
        type: input.type,
        title: input.title,
        message: input.message,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
      })
    )
  );
}
