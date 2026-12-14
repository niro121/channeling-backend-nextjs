import { checkRouteAccess } from '@/lib/server-permissions';
import { redirect } from 'next/navigation';
import { fetchServerSession } from '@/lib/session';
import prisma from '@/lib/prisma';
import { formatUserDisplayName } from '@/lib/helpers/user-display.helper';
import { getReportUserOptionsAction } from '@/app/actions/reports/user-activity.action';
import { getReportFilterOptions } from '@/services/reference/report-filter-options.service';
import ShiftEndDateManualEditReportContent from './shift-end-date-manual-edit-report-content';

export const dynamic = 'force-dynamic';

export default async function ShiftEndDateManualEditReportPage() {
  const canView = await checkRouteAccess('/reports/shift-end-date-manual-edit');
  if (!canView) redirect('/unauthorized-access');

  const session = await fetchServerSession();

  const [currentUser, usersRes, filterOptions] = await Promise.all([
    session?.user?.id
      ? prisma.user.findUnique({
          where: { id: session.user.id },
          select: { id: true, name: true, staff: { select: { code: true } } },
        })
      : Promise.resolve(null),
    getReportUserOptionsAction(),
    getReportFilterOptions({ locations: true }),
  ]);

  const currentUserName = formatUserDisplayName(
    currentUser?.name ?? session?.user?.name,
    currentUser?.id ?? session?.user?.id,
    currentUser?.staff?.code
  );

  const userOptions = usersRes.success && usersRes.data ? usersRes.data : [];
  const locationOptions =
    filterOptions.success && filterOptions.locationOptions
      ? filterOptions.locationOptions.filter((opt) => opt.id !== '__all__')
      : [];

  return (
    <ShiftEndDateManualEditReportContent
      currentUserName={currentUserName}
      userOptions={userOptions}
      locationOptions={locationOptions}
    />
  );
}
