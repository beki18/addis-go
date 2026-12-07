'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DataState, PageHeader, StatusBadge, VERIFICATION_MAP } from '@/components/admin/ui';
import { apiFetch, timeAgo, type DriverView } from '@/lib/api';

export default function DriversPage() {
  const [drivers, setDrivers] = React.useState<DriverView[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [working, setWorking] = React.useState<number | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ drivers: DriverView[] }>('/admin/drivers?status=all');
      setDrivers(data.drivers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the drivers.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(driver: DriverView, status: 'active' | 'suspended' | 'disabled') {
    setWorking(driver.userId);
    try {
      await apiFetch(`/admin/users/${driver.userId}/status`, {
        method: 'POST',
        body: { status },
      });
      toast.success(`${driver.name} is now ${status}.`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not change this account.');
    } finally {
      setWorking(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Drivers"
        description="Every driver on the platform and the state of their account."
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
              empty={drivers.length === 0}
              onRetry={() => void load()}
              emptyTitle="No drivers yet"
              emptyDescription="Drivers appear here once they submit an application."
            >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-medium">Driver</th>
                      <th scope="col" className="px-4 py-3 font-medium">Plate</th>
                      <th scope="col" className="px-4 py-3 font-medium">Vehicle</th>
                      <th scope="col" className="px-4 py-3 font-medium">Rating</th>
                      <th scope="col" className="px-4 py-3 font-medium">Trips</th>
                      <th scope="col" className="px-4 py-3 font-medium">Verification</th>
                      <th scope="col" className="px-4 py-3 font-medium">Joined</th>
                      <th scope="col" className="px-4 py-3 font-medium">Account</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {drivers.map((driver) => (
                      <tr key={driver.userId}>
                        <td className="px-4 py-3">
                          {driver.name}
                          <span className="block text-xs text-muted-foreground">{driver.phone}</span>
                        </td>
                        <td className="px-4 py-3 tabular-nums">{driver.plate}</td>
                        <td className="px-4 py-3">
                          {[driver.carMake, driver.carModel].filter(Boolean).join(' ') || '—'}
                        </td>
                        <td className="px-4 py-3 tabular-nums">{driver.rating.toFixed(1)}</td>
                        <td className="px-4 py-3 tabular-nums">{driver.tripsDone}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={driver.verification} map={VERIFICATION_MAP} />
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{timeAgo(driver.createdAt)}</td>
                        <td className="px-4 py-3">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="outline" size="sm" disabled={working !== null}>
                                {working === driver.userId ? (
                                  <Loader2 className="animate-spin" />
                                ) : (
                                  'Manage'
                                )}
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => void setStatus(driver, 'active')}>
                                Set active
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => void setStatus(driver, 'suspended')}>
                                Suspend
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive"
                                onClick={() => void setStatus(driver, 'disabled')}
                              >
                                Disable account
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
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
