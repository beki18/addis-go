'use client';

import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DataState, PageHeader } from '@/components/admin/ui';
import { apiFetch, formatBirr, timeAgo } from '@/lib/api';

interface RequestRow {
  id: number;
  customerId: number;
  customerName: string;
  from_location_id: number;
  to_location_id: number;
  distanceKm: number;
  estimateBirr: number;
  offerBirr: number;
  paymentMethod: string;
  status: string;
  pickupPin: string;
  createdAt: string;
  bidCount: number;
  minBid: number | null;
}

export default function RequestsPage() {
  const [requests, setRequests] = React.useState<RequestRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ requests: RequestRow[] }>('/admin/requests');
      setRequests(data.requests);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the requests.');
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
        title="Ride requests"
        description="Every request a customer has posted, with the bidding activity behind it."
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
              empty={requests.length === 0}
              onRetry={() => void load()}
              emptyTitle="No ride requests"
              emptyDescription="Requests appear here as soon as a customer posts one."
            >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-medium">Request</th>
                      <th scope="col" className="px-4 py-3 font-medium">Customer</th>
                      <th scope="col" className="px-4 py-3 font-medium">Offer</th>
                      <th scope="col" className="px-4 py-3 font-medium">Estimate</th>
                      <th scope="col" className="px-4 py-3 font-medium">Bids</th>
                      <th scope="col" className="px-4 py-3 font-medium">Status</th>
                      <th scope="col" className="px-4 py-3 font-medium">When</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {requests.map((request) => (
                      <tr key={request.id}>
                        <td className="px-4 py-3 tabular-nums">#{request.id}</td>
                        <td className="px-4 py-3">{request.customerName}</td>
                        <td className="px-4 py-3 tabular-nums">{formatBirr(request.offerBirr)}</td>
                        <td className="px-4 py-3 tabular-nums">{formatBirr(request.estimateBirr)}</td>
                        <td className="px-4 py-3 tabular-nums">
                          {request.bidCount}
                          {request.minBid != null ? (
                            <span className="block text-xs text-muted-foreground">
                              from {formatBirr(request.minBid)}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3">{request.status}</td>
                        <td className="px-4 py-3 text-muted-foreground">{timeAgo(request.createdAt)}</td>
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
