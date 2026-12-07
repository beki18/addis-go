'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Check, ExternalLink, Loader2, RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { DataState, PageHeader, StatusBadge, VERIFICATION_MAP } from '@/components/admin/ui';
import {
  API_BASE,
  apiFetch,
  formatBirr,
  getAccessToken,
  timeAgo,
  type DriverView,
} from '@/lib/api';

const DOC_LABELS: Record<string, string> = {
  fayda: 'Fayda card',
  license: 'Driving licence',
  car_photo: 'Car photo',
  car_video: 'Car video',
  receipt: 'Payment receipt',
  profile: 'Profile photo',
};

export default function VerificationQueuePage() {
  const [drivers, setDrivers] = React.useState<DriverView[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<'pending' | 'auto_pass' | 'approved' | 'rejected' | 'all'>('pending');

  const [active, setActive] = React.useState<DriverView | null>(null);
  const [rejectOpen, setRejectOpen] = React.useState(false);
  const [rejectReason, setRejectReason] = React.useState('');
  const [reasonError, setReasonError] = React.useState<string | null>(null);
  const [working, setWorking] = React.useState<'approve' | 'reject' | null>(null);

  const load = React.useCallback(async (nextFilter = filter) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ drivers: DriverView[] }>(
        `/admin/drivers?status=${nextFilter}`,
      );
      setDrivers(data.drivers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the queue.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  React.useEffect(() => {
    void load(filter);
  }, [load, filter]);

  async function approve(driver: DriverView) {
    setWorking('approve');
    try {
      await apiFetch(`/admin/drivers/${driver.userId}/verify`, {
        method: 'POST',
        body: { approve: true },
      });
      toast.success(`${driver.name} is now an approved driver.`);
      setActive(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not approve this driver.');
    } finally {
      setWorking(null);
    }
  }

  async function reject() {
    if (!active) return;
    if (rejectReason.trim().length < 5) {
      setReasonError('Tell the driver what to fix, in at least 5 characters.');
      return;
    }
    setReasonError(null);
    setWorking('reject');
    try {
      await apiFetch(`/admin/drivers/${active.userId}/verify`, {
        method: 'POST',
        body: { approve: false, reason: rejectReason.trim() },
      });
      toast.success(`${active.name} was rejected. They can apply again with new photos.`);
      setRejectOpen(false);
      setRejectReason('');
      setActive(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not reject this driver.');
    } finally {
      setWorking(null);
    }
  }

  const tabs: Array<{ value: typeof filter; label: string }> = [
    { value: 'pending', label: 'Pending' },
    { value: 'auto_pass', label: 'Auto-checked' },
    { value: 'approved', label: 'Approved' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'all', label: 'All' },
  ];

  return (
    <>
      <PageHeader
        title="Driver verification"
        description="Check the documents, the vehicle photos and the automated vehicle check before approving a driver."
        action={
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? 'animate-spin' : undefined} />
            Refresh
          </Button>
        }
      />

      <div className="space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter drivers">
          {tabs.map((tab) => (
            <Button
              key={tab.value}
              role="tab"
              aria-selected={filter === tab.value}
              variant={filter === tab.value ? 'default' : 'outline'}
              size="sm"
              onClick={() => setFilter(tab.value)}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <Card>
          <CardContent className="p-0">
            <DataState
              loading={loading}
              error={error}
              empty={drivers.length === 0}
              onRetry={() => void load()}
              emptyTitle="No drivers in this queue"
              emptyDescription={
                filter === 'pending'
                  ? 'Every application has been reviewed.'
                  : 'Try a different filter.'
              }
            >
              <ul className="divide-y">
                {drivers.map((driver) => {
                  const latestCheck = driver.checks[0];
                  return (
                    <li key={driver.userId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{driver.name || 'Unnamed driver'}</p>
                          <StatusBadge status={driver.verification} map={VERIFICATION_MAP} />
                          {driver.online ? (
                            <Badge variant="outline">Online</Badge>
                          ) : null}
                        </div>
                        <p className="text-sm text-muted-foreground">
                          {driver.phone} · Plate {driver.plate} · {driver.documents.length} files
                        </p>
                        {latestCheck?.detectedPlate ? (
                          <p className="text-sm text-muted-foreground">
                            Check read plate {latestCheck.detectedPlate}
                            {latestCheck.plateMatch ? ' (matches)' : ' (does not match)'}
                          </p>
                        ) : null}
                        <p className="text-xs text-muted-foreground">Applied {timeAgo(driver.createdAt)}</p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={() => setActive(driver)}
                      >
                        Review
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </DataState>
          </CardContent>
        </Card>
      </div>

      <Dialog open={Boolean(active)} onOpenChange={(open) => !open && setActive(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          {active ? (
            <>
              <DialogHeader>
                <DialogTitle>{active.name || 'Driver application'}</DialogTitle>
                <DialogDescription>
                  {active.phone} · Fayda {active.fayda ?? 'not provided'} · Licence {active.licenseNo}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-5">
                <section className="space-y-2">
                  <h3 className="text-sm font-medium">Vehicle</h3>
                  <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                    <div>
                      <p className="text-muted-foreground">Plate</p>
                      <p className="font-medium">{active.plate}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Make</p>
                      <p className="font-medium">{active.carMake || '—'}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Model</p>
                      <p className="font-medium">{active.carModel || '—'}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Colour</p>
                      <p className="font-medium">{active.carColor || '—'}</p>
                    </div>
                  </div>
                </section>

                {active.checks.length ? (
                  <section className="space-y-2">
                    <h3 className="text-sm font-medium">Automated vehicle check</h3>
                    <div className="rounded-md border p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">{active.checks[0].provider}</Badge>
                        <StatusBadge status={active.checks[0].status} map={VERIFICATION_MAP} />
                        {active.checks[0].confidence != null ? (
                          <span className="text-muted-foreground">
                            {Math.round(active.checks[0].confidence * 100)}% confidence
                          </span>
                        ) : null}
                      </div>
                      {active.checks[0].reasons.length ? (
                        <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
                          {active.checks[0].reasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </section>
                ) : null}

                <section className="space-y-2">
                  <h3 className="text-sm font-medium">Documents</h3>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {active.documents.map((doc) => (
                      <a
                        key={doc.id}
                        href={`${API_BASE}${doc.url}`}
                        target="_blank"
                        rel="noreferrer"
                        className="group relative flex aspect-[4/3] items-end overflow-hidden rounded-md border bg-muted"
                      >
                        {doc.kind === 'car_video' ? (
                          <video
                            src={`${API_BASE}${doc.url}`}
                            className="absolute inset-0 size-full object-cover"
                            muted
                            playsInline
                          />
                        ) : (
                          <img
                            src={`${API_BASE}${doc.url}`}
                            alt={DOC_LABELS[doc.kind] ?? doc.kind}
                            className="absolute inset-0 size-full object-cover"
                          />
                        )}
                        <span className="relative z-10 flex w-full items-center justify-between gap-1 bg-background/85 px-2 py-1 text-xs">
                          {DOC_LABELS[doc.kind] ?? doc.kind}
                          <ExternalLink className="size-3 opacity-70" aria-hidden />
                        </span>
                      </a>
                    ))}
                  </div>
                </section>

                {active.subscriptions.length ? (
                  <section className="space-y-2">
                    <h3 className="text-sm font-medium">Subscriptions</h3>
                    <ul className="space-y-1 text-sm text-muted-foreground">
                      {active.subscriptions.map((sub) => (
                        <li key={sub.id}>
                          {sub.months} month{sub.months > 1 ? 's' : ''} · {formatBirr(sub.amountBirr)} ·{' '}
                          {sub.status}
                          {sub.expiresAt ? ` · until ${new Date(sub.expiresAt).toLocaleDateString()}` : ''}
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>

              <Separator />

              <DialogFooter>
                <Button variant="outline" onClick={() => setActive(null)}>
                  Close
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => {
                    setRejectReason('');
                    setReasonError(null);
                    setRejectOpen(true);
                  }}
                >
                  <X />
                  Reject
                </Button>
                <Button onClick={() => void approve(active)} disabled={working !== null}>
                  {working === 'approve' ? <Loader2 className="animate-spin" /> : <Check />}
                  Approve driver
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject this application</DialogTitle>
            <DialogDescription>
              Tell the driver exactly what to fix. They can apply again with new photos.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="reject-reason">Reason</Label>
            <Textarea
              id="reject-reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="The number plate in the photo reads AA 54321, not AA 12345. Please re-photograph the plate."
              rows={4}
              aria-invalid={reasonError !== null}
              disabled={working !== null}
            />
            {reasonError ? (
              <p role="alert" className="text-sm text-destructive">
                {reasonError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)} disabled={working !== null}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void reject()} disabled={working !== null}>
              {working === 'reject' ? <Loader2 className="animate-spin" /> : null}
              Reject application
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

void getAccessToken;
