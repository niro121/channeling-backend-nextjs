import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/server-permissions';
import OvertimeGuideWorkspace from './overtime-guide-workspace';

export default async function OvertimeGuidePage() {
  try {
    await requirePermission('overtime-requests', 'view');
  } catch {
    redirect('/unauthorized-access');
  }

  return <OvertimeGuideWorkspace />;
}
