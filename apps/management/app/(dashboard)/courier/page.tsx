import Link from 'next/link';
import { MapPin, Navigation, Route, UserRound } from 'lucide-react';
import { isCourierConfigured } from '@/lib/courier/config';

export const dynamic = 'force-dynamic';

export default function CourierHubPage() {
  if (!isCourierConfigured()) {
    return (
      <div className="w-full rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Courier is not configured. Set <code className="text-xs">MANAGEMENT_DATABASE_URL</code> in the management
        app env (same URL as tasks).
      </div>
    );
  }

  const cards = [
    {
      href: '/centers',
      title: 'Collection centers',
      description: 'Save locations drivers collect from, with a 50m collect radius.',
      icon: MapPin
    },
    {
      href: '/courier/routes',
      title: 'Routes',
      description: 'Build ordered routes from those centers for ride assignment.',
      icon: Route
    },
    {
      href: '/courier/drivers',
      title: 'Drivers',
      description: 'Create driver logins and optional vehicles for the Expo app.',
      icon: UserRound
    },
    {
      href: '/courier/rides',
      title: 'Rides',
      description: 'Assign a route to a driver and track stop collection status.',
      icon: Navigation
    }
  ];

  return (
    <div className="flex w-full flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Manage centers, routes, drivers, and ride assignments.
      </p>
      <ul className="grid w-full gap-3 sm:grid-cols-2">
        {cards.map(({ href, title, description, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              className="flex h-full flex-col gap-2 rounded-2xl border bg-card p-4 transition-colors hover:bg-muted/40"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Icon className="h-5 w-5" />
              </span>
              <p className="font-medium">{title}</p>
              <p className="text-sm text-muted-foreground">{description}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
