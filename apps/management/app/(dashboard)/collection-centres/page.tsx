import Link from 'next/link';
import { CollectionCentresView } from '@/components/figures/collection-centres-view';
import { getAlerts } from '@/lib/alerts/engine';
import { resolveRange } from '@/lib/collection-reports/compare';
import { getCollectionCentres } from '@/lib/collection-reports/dashboard';
import { getManagementFeatures } from '@/lib/management-access';

export const dynamic = 'force-dynamic';

function Message({ children }: { children: React.ReactNode }) {
  return <div className="w-full rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">{children}</div>;
}

export default async function CollectionCentresPage({ searchParams }: { searchParams: Promise<{ from?: string | string[]; to?: string | string[] }> }) {
  const features = await getManagementFeatures();
  if (!features.collectionCentres.view) {
    return <Message>You don&apos;t have access to collection centres. Ask an admin to switch it on under Management App Overview.</Message>;
  }
  const { from, to } = await searchParams;
  const range = resolveRange(typeof from === 'string' ? from : null, typeof to === 'string' ? to : null);
  if (!range) {
    return (
      <Message>
        Choose dates up to today, two years at most.{' '}
        <Link href="/collection-centres" className="font-medium text-primary">
          Back to this month
        </Link>
      </Message>
    );
  }
  const [data, alerts] = await Promise.all([
    getCollectionCentres(range),
    getAlerts('wellness').catch((e) => {
      console.error('[collection centres] alerts', e);
      return null;
    })
  ]);
  return <CollectionCentresView data={data} alerts={alerts} />;
}
