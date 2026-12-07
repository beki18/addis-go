'use client';

import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader, StatCard } from '@/components/admin/ui';
import { apiFetch, formatBirr, type Kpis } from '@/lib/api';

export default function AdminOverviewPage() {
  const [kpis, setKpis] = React.useState<Kpis | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ kpis: Kpis }>('/admin/overview');
      setKpis(data.kpis);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <PageHeader
        title="Overview"
        description="Live operational picture for Addis Ababa."
        action={
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? 'animate-spin' : undefined} />
            Refresh
          </Button>
        }
      />

      <div className="space-y-6 p-4 sm:p-6">
        {error ? (
          <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-4">
            <p className="font-medium text-destructive">Could not load the overview</p>
            <p className="mt-1 text-sm text-muted-foreground">{error}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : null}

        {loading && !kpis ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, index) => (
              <Skeleton key={index} className="h-24" />
            ))}
          </div>
        ) : kpis ? (
          <>
            <section aria-labelledby="queue-heading" className="space-y-3">
              <h2 id="queue-heading" className="text-sm font-medium text-muted-foreground">
                Needs your attention
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                  label="Drivers to verify"
                  value={kpis.driversPending}
                  hint="Applications waiting for review"
                  tone={kpis.driversPending > 0 ? 'warning' : 'default'}
                />
                <StatCard
                  label="Payments to confirm"
                  value={kpis.pendingPayments}
                  hint="Receipts waiting for approval"
                  tone={kpis.pendingPayments > 0 ? 'warning' : 'default'}
                />
                <StatCard
                  label="Open disputes"
                  value={kpis.openDisputes}
                  hint="Trips under review"
                  tone={kpis.openDisputes > 0 ? 'warning' : 'default'}
                />
                <StatCard
                  label="Open tickets"
                  value={kpis.openTickets}
                  hint="Customer messages"
                  tone={kpis.openTickets > 0 ? 'warning' : 'default'}
                />
              </div>
            </section>

            <section aria-labelledby="network-heading" className="space-y-3">
              <h2 id="network-heading" className="text-sm font-medium text-muted-foreground">
                The network
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard label="Drivers online" value={kpis.driversOnline} hint="Right now" tone="positive" />
                <StatCard label="Total drivers" value={kpis.driversTotal} hint={`${kpis.driversAutoPass} auto-checked`} />
                <StatCard label="Customers" value={kpis.customers30d} hint="Signed up in the last 30 days" />
                <StatCard label="Trips completed" value={kpis.tripsCompleted} hint={`${kpis.tripsActive} active now`} />
              </div>
            </section>

            <section aria-labelledby="revenue-heading" className="space-y-3">
              <h2 id="revenue-heading" className="text-sm font-medium text-muted-foreground">
                Revenue and quality
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                  label="Subscription revenue"
                  value={formatBirr(kpis.revenueBirr)}
                  hint="All approved payments"
                  tone="positive"
                />
                <StatCard label="Last 30 days" value={formatBirr(kpis.revenue30dBirr)} tone="positive" />
                <StatCard label="Requests in 24 h" value={kpis.requests24h} />
                <StatCard
                  label="Average rating"
                  value={kpis.avgRating > 0 ? kpis.avgRating.toFixed(2) : '—'}
                  hint="Across all reviewed trips"
                />
              </div>
            </section>
          </>
        ) : null}
      </div>
    </>
  );
}
