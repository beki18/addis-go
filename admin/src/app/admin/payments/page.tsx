'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Check, ExternalLink, Loader2, RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DataState, PageHeader, StatusBadge, PAYMENT_MAP } from '@/components/admin/ui';
import { API_BASE, apiFetch, formatBirr, timeAgo, type PaymentView } from '@/lib/api';

export default function PaymentsPage() {
  const [payments, setPayments] = React.useState<PaymentView[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [notes, setNotes] = React.useState<Record<number, string>>({});
  const [working, setWorking] = React.useState<number | null>(null);

  const load = React.useCallback(async (nextStatus = status) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ payments: PaymentView[] }>(`/admin/payments?status=${nextStatus}`);
      setPayments(data.payments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the payments.');
    } finally {
      setLoading(false);
    }
  }, [status]);

  React.useEffect(() => {
    void load(status);
  }, [load, status]);

  async function decide(payment: PaymentView, approve: boolean) {
    setWorking(payment.id);
    try {
      await apiFetch(`/admin/payments/${payment.id}/decision`, {
        method: 'POST',
        body: { approve, note: notes[payment.id]?.trim() || undefined },
      });
      toast.success(
        approve
          ? `Payment confirmed. ${payment.driverName}'s subscription is now active.`
          : `Payment rejected. ${payment.driverName} was not charged for a subscription.`,
      );
      setNotes((prev) => ({ ...prev, [payment.id]: '' }));
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not review this payment.');
    } finally {
      setWorking(null);
    }
  }

  const tabs: Array<{ value: typeof status; label: string }> = [
    { value: 'pending', label: 'Awaiting review' },
    { value: 'approved', label: 'Approved' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'all', label: 'All' },
  ];

  return (
    <>
      <PageHeader
        title="Payments"
        description="Confirm the subscription payments drivers made by Telebirr, CBE Birr, cash or bank transfer."
        action={
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? 'animate-spin' : undefined} />
            Refresh
          </Button>
        }
      />

      <div className="space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter payments">
          {tabs.map((tab) => (
            <Button
              key={tab.value}
              role="tab"
              aria-selected={status === tab.value}
              variant={status === tab.value ? 'default' : 'outline'}
              size="sm"
              onClick={() => setStatus(tab.value)}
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
              empty={payments.length === 0}
              onRetry={() => void load()}
              emptyTitle="No payments in this queue"
              emptyDescription="Payments appear here as soon as a driver uploads a receipt."
            >
              <ul className="divide-y">
                {payments.map((payment) => (
                  <li key={payment.id} className="space-y-3 p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{payment.driverName}</p>
                          <StatusBadge status={payment.status} map={PAYMENT_MAP} />
                        </div>
                        <p className="text-sm text-muted-foreground">
                          {formatBirr(payment.amountBirr)} · {payment.method} · {payment.driverPhone}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          Reference: {payment.reference || 'not provided'}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Submitted {timeAgo(payment.createdAt)}
                          {payment.reviewedAt ? ` · reviewed ${timeAgo(payment.reviewedAt)}` : ''}
                        </p>
                        {payment.reviewNote ? (
                          <p className="text-sm">Note: {payment.reviewNote}</p>
                        ) : null}
                      </div>

                      {payment.receiptUrl ? (
                        <a
                          href={`${API_BASE}${payment.receiptUrl}`}
                          target="_blank"
                          rel="noreferrer"
                          className="shrink-0"
                        >
                          <Button variant="outline" size="sm">
                            <ExternalLink />
                            View receipt
                          </Button>
                        </a>
                      ) : (
                        <p className="shrink-0 text-sm text-muted-foreground">No receipt uploaded</p>
                      )}
                    </div>

                    {payment.status === 'pending' ? (
                      <div className="space-y-2">
                        <Label htmlFor={`note-${payment.id}`} className="text-xs text-muted-foreground">
                          Review note (optional)
                        </Label>
                        <Textarea
                          id={`note-${payment.id}`}
                          rows={2}
                          placeholder="Matches the Telebirr statement for 12 March."
                          value={notes[payment.id] ?? ''}
                          onChange={(e) =>
                            setNotes((prev) => ({ ...prev, [payment.id]: e.target.value }))
                          }
                          disabled={working !== null}
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            onClick={() => void decide(payment, true)}
                            disabled={working !== null}
                          >
                            {working === payment.id ? (
                              <Loader2 className="animate-spin" />
                            ) : (
                              <Check />
                            )}
                            Confirm payment
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => void decide(payment, false)}
                            disabled={working !== null}
                          >
                            {working === payment.id ? (
                              <Loader2 className="animate-spin" />
                            ) : (
                              <X />
                            )}
                            Reject
                          </Button>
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
