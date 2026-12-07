'use client';

import * as React from 'react';
import { AlertCircle, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

/** A page title with an optional action on the right. */
export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

/** A single headline number. */
export function StatCard({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: 'default' | 'warning' | 'positive';
}) {
  const toneClass =
    tone === 'warning'
      ? 'text-destructive'
      : tone === 'positive'
        ? 'text-emerald-600 dark:text-emerald-400'
        : 'text-foreground';
  return (
    <Card>
      <CardContent className="px-4 py-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold tabular-nums ${toneClass}`}>{value}</p>
        {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  );
}

/** Skeleton rows for a table while it loads. */
export function TableSkeleton({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div className="space-y-2 p-4">
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div key={rowIndex} className="flex items-center gap-3">
          {Array.from({ length: columns }).map((__, columnIndex) => (
            <Skeleton key={columnIndex} className="h-9 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** The three states every async list needs. */
export function DataState({
  loading,
  error,
  empty,
  onRetry,
  emptyTitle = 'Nothing here yet',
  emptyDescription,
  children,
}: {
  loading: boolean;
  error: string | null;
  empty: boolean;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  children: React.ReactNode;
}) {
  if (loading) return <TableSkeleton />;

  if (error) {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-14 text-center">
        <AlertCircle className="size-6 text-destructive" aria-hidden />
        <div>
          <p className="font-medium">Could not load this list</p>
          <p className="mt-1 text-sm text-muted-foreground">{error}</p>
        </div>
        {onRetry ? (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw />
            Try again
          </Button>
        ) : null}
      </div>
    );
  }

  if (empty) {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-14 text-center">
        <Inbox className="size-6 text-muted-foreground" aria-hidden />
        <div>
          <p className="font-medium">{emptyTitle}</p>
          {emptyDescription ? (
            <p className="mt-1 text-sm text-muted-foreground">{emptyDescription}</p>
          ) : null}
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

/** A status pill that never relies on colour alone. */
export function StatusBadge({
  status,
  map,
}: {
  status: string;
  map: Record<string, { label: string; variant?: 'default' | 'secondary' | 'destructive' | 'outline' }>;
}) {
  const entry = map[status] ?? { label: status };
  return <Badge variant={entry.variant ?? 'secondary'}>{entry.label}</Badge>;
}

export const VERIFICATION_MAP: Record<
  string,
  { label: string; variant?: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  pending: { label: 'Pending review', variant: 'secondary' },
  auto_pass: { label: 'Auto-checked', variant: 'outline' },
  review: { label: 'Needs review', variant: 'secondary' },
  approved: { label: 'Approved', variant: 'default' },
  rejected: { label: 'Rejected', variant: 'destructive' },
};

export const PAYMENT_MAP: Record<
  string,
  { label: string; variant?: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  pending: { label: 'Awaiting review', variant: 'secondary' },
  approved: { label: 'Approved', variant: 'default' },
  rejected: { label: 'Rejected', variant: 'destructive' },
};

export const TRIP_MAP: Record<
  string,
  { label: string; variant?: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  active: { label: 'Active', variant: 'default' },
  arrived: { label: 'Arrived', variant: 'default' },
  completed: { label: 'Completed', variant: 'secondary' },
  cancelled: { label: 'Cancelled', variant: 'outline' },
  disputed: { label: 'Disputed', variant: 'destructive' },
};

export const TICKET_MAP: Record<
  string,
  { label: string; variant?: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  open: { label: 'Open', variant: 'secondary' },
  answered: { label: 'Answered', variant: 'default' },
  closed: { label: 'Closed', variant: 'outline' },
};

export const DISPUTE_MAP: Record<
  string,
  { label: string; variant?: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  open: { label: 'Open', variant: 'destructive' },
  under_review: { label: 'Under review', variant: 'secondary' },
  resolved: { label: 'Resolved', variant: 'default' },
};

/** Small inline spinner for a control that is working. */
export function InlineSpinner({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <Loader2 className="size-3.5 animate-spin" aria-hidden />
      {label}
    </span>
  );
}
