'use client';

import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DataState, PageHeader, StatusBadge, TRIP_MAP } from '@/components/admin/ui';
import { apiFetch, formatBirr, timeAgo, type TripView } from '@/lib/api';

export default function TripsPage() {
  const [trips, setTrips] = React.useState<TripView[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ trips: TripView[] }>('/admin/trips');
      setTrips(data.trips);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the trips.');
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
        title="Trips"
        description="Every ride on the platform, newest first."
        action={
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? 'animate-spin' : undefined} />
            Refresh
          </Button>
        }
      />

      <div className="space-y-4 p-4 sm:p-6">
        <Card>
          <CardContent className="p-0">
            <DataState
              loading={loading}
              error={error}
              empty={trips.length === 0}
              onRetry={() => void load()}
              emptyTitle="No trips yet"
              emptyDescription="Trips appear here once a customer accepts a driver bid."
            >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-medium">Trip</th>
                      <th scope="col" className="px-4 py-3 font-medium">Customer</th>
                      <th scope="col" className="px-4 py-3 font-medium">Driver</th>
                      <th scope="col" className="px-4 py-3 font-medium">Fare</th>
                      <th scope="col" className="px-4 py-3 font-medium">Status</th>
                      <th scope="col" className="px-4 py-3 font-medium">When</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {trips.map((trip) => (
                      <tr key={trip.id}>
                        <td className="px-4 py-3 tabular-nums">#{trip.id}</td>
                        <td className="px-4 py-3">{trip.customerName}</td>
                        <td className="px-4 py-3">
                          {trip.driverName ?? '—'}
                          {trip.plate ? (
                            <span className="block text-xs text-muted-foreground">{trip.plate}</span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 tabular-nums">{formatBirr(trip.fareBirr)}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={trip.status} map={TRIP_MAP} />
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{timeAgo(trip.startedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </DataState>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
