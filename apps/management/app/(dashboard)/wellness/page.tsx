import Link from 'next/link';
import { WellnessView } from '@/components/figures/wellness-view';
import { resolveRange } from '@/lib/collection-reports/compare';
import { getManagementFeatures } from '@/lib/management-access';
import { getPackages } from '@/lib/packages/dashboard';

export const dynamic = 'force-dynamic';

function Message({ children }: { children: React.ReactNode }) {
  return <div className="w-full rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">{children}</div>;
}

export default async function WellnessPage({ searchParams }: { searchParams: Promise<{ from?: string | string[]; to?: string | string[] }> }) {
  const features = await getManagementFeatures();
  if (!features.wellness.view) {
    return <Message>You don&apos;t have access to wellness packages. Ask an admin to switch it on under Management App Overview.</Message>;
  }
  const { from, to } = await searchParams;
  const range = resolveRange(typeof from === 'string' ? from : null, typeof to === 'string' ? to : null);
  if (!range) {
    return (
      <Message>
        Choose dates up to today, two years at most.{' '}
        <Link href="/wellness" className="font-medium text-primary">
          Back to this month
        </Link>
      </Message>
    );
  }
  return <WellnessView data={{ ...(await getPackages(range)), canEdit: features.packages.edit }} />;
}
