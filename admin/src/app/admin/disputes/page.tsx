'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DataState, PageHeader, StatusBadge, DISPUTE_MAP } from '@/components/admin/ui';
import { apiFetch, formatBirr, timeAgo, type DisputeView } from '@/lib/api';

export default function DisputesPage() {
  const [disputes, setDisputes] = React.useState<DisputeView[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [resolutions, setResolutions] = React.useState<Record<number, string>>({});
  const [working, setWorking] = React.useState<number | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ disputes: DisputeView[] }>('/admin/disputes');
      setDisputes(data.disputes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the disputes.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function resolve(dispute: DisputeView, status: 'under_review' | 'resolved') {
    setWorking(dispute.id);
    try {
      await apiFetch(`/admin/disputes/${dispute.id}/resolve`, {
        method: 'POST',
        body: {
          status,
          resolution: resolutions[dispute.id]?.trim() || undefined,
        },
      });
      toast.success(status === 'resolved' ? 'Dispute resolved.' : 'Dispute marked as under review.');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update this dispute.');
    } finally {
      setWorking(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Disputes"
        description="Trips that a customer or driver has disputed."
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
              empty={disputes.length === 0}
              onRetry={() => void load()}
              emptyTitle="No disputes"
              emptyDescription="Nothing has been disputed on the platform."
            >
              <ul className="divide-y">
                {disputes.map((dispute) => (
                  <li key={dispute.id} className="space-y-3 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">Trip #{dispute.trip?.id ?? dispute.tripId}</p>
                      <StatusBadge status={dispute.status} map={DISPUTE_MAP} />
                      <span className="text-sm text-muted-foreground">
                        {formatBirr(dispute.trip?.fareBirr ?? 0)}
                      </span>
                    </div>
                    <p className="text-sm">{dispute.reason}</p>
                    <p className="text-xs text-muted-foreground">
                      Raised by {dispute.raisedByName ?? 'unknown'} · customer {dispute.customerName ?? '—'} · driver{' '}
                      {dispute.driverName ?? '—'} · {timeAgo(dispute.createdAt)}
                    </p>

                    {dispute.resolution ? (
                      <p className="rounded-md border bg-muted/40 p-3 text-sm">
                        <span className="font-medium">Resolution: </span>
                        {dispute.resolution}
                      </p>
                    ) : null}

                    {dispute.status !== 'resolved' ? (
                      <div className="space-y-2">
                        <Label
                          htmlFor={`resolution-${dispute.id}`}
                          className="text-xs text-muted-foreground"
                        >
                          Resolution
                        </Label>
                        <Textarea
                          id={`resolution-${dispute.id}`}
                          rows={2}
                          placeholder="Refunded the 30 birr difference in cash at the meeting point."
                          value={resolutions[dispute.id] ?? ''}
                          onChange={(e) =>
                            setResolutions((prev) => ({ ...prev, [dispute.id]: e.target.value }))
                          }
                          disabled={working !== null}
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            onClick={() => void resolve(dispute, 'resolved')}
                            disabled={working !== null}
                          >
                            {working === dispute.id ? <Loader2 className="animate-spin" /> : null}
                            Mark resolved
                          </Button>
                          {dispute.status === 'open' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void resolve(dispute, 'under_review')}
                              disabled={working !== null}
                            >
                              Take it
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </DataState>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
