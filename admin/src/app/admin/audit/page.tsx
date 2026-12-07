'use client';

import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DataState, PageHeader } from '@/components/admin/ui';
import { apiFetch, timeAgo } from '@/lib/api';

interface AuditRow {
  id: number;
  adminId: number | null;
  action: string;
  entity: string;
  entityId: string | null;
  createdAt: string;
}

export default function AuditPage() {
  const [rows, setRows] = React.useState<AuditRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ audit: AuditRow[] }>('/admin/audit');
      setRows(data.audit);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the activity log.');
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
        title="Activity log"
        description="Every decision an administrator made on the platform."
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
              empty={rows.length === 0}
              onRetry={() => void load()}
              emptyTitle="No activity recorded"
              emptyDescription="Approvals, rejections and pricing changes are logged here."
            >
              <ul className="divide-y">
                {rows.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-4 p-4 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium">{row.action}</span>
                      <span className="ml-2 text-muted-foreground">
                        {row.entity} {row.entityId}
                      </span>
                    </span>
                    <span className="shrink-0 text-muted-foreground">{timeAgo(row.createdAt)}</span>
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
