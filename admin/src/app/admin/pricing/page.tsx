'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Loader2, RefreshCw, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DataState, PageHeader } from '@/components/admin/ui';
import { apiFetch, formatBirr, type PlanView, type SettingsView } from '@/lib/api';

export default function PricingPage() {
  const [plans, setPlans] = React.useState<PlanView[]>([]);
  const [settings, setSettings] = React.useState<SettingsView>({});
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [planPrices, setPlanPrices] = React.useState<Record<number, string>>({});
  const [base, setBase] = React.useState('');
  const [perKm, setPerKm] = React.useState('');
  const [savingPlans, setSavingPlans] = React.useState(false);
  const [savingEstimate, setSavingEstimate] = React.useState(false);
  const [planError, setPlanError] = React.useState<string | null>(null);
  const [estimateError, setEstimateError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ plans: PlanView[]; settings: SettingsView }>('/admin/plans');
      setPlans(data.plans);
      setSettings(data.settings);
      setPlanPrices(Object.fromEntries(data.plans.map((p) => [p.months, String(p.priceBirr)])));
      setBase(data.settings.estimate_base ?? '');
      setPerKm(data.settings.estimate_per_km ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the pricing.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function savePlan(months: number) {
    const value = Number(planPrices[months]);
    if (!Number.isInteger(value) || value < 0) {
      setPlanError('Enter the price as a whole number of birr.');
      return;
    }
    setPlanError(null);
    setSavingPlans(true);
    try {
      await apiFetch('/admin/plans', {
        method: 'POST',
        body: { months, priceBirr: value },
      });
      toast.success(`${months} month plan is now ${formatBirr(value)}.`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save the plan price.');
    } finally {
      setSavingPlans(false);
    }
  }

  async function saveEstimate() {
    const baseValue = Number(base);
    const perKmValue = Number(perKm);
    if (!Number.isInteger(baseValue) || baseValue < 0) {
      setEstimateError('The base fare must be a whole number of birr.');
      return;
    }
    if (!Number.isInteger(perKmValue) || perKmValue < 0) {
      setEstimateError('The per-kilometre fare must be a whole number of birr.');
      return;
    }
    setEstimateError(null);
    setSavingEstimate(true);
    try {
      await apiFetch('/admin/settings/estimate', {
        method: 'POST',
        body: { estimate_base: baseValue, estimate_per_km: perKmValue },
      });
      toast.success('Fare pricing updated.');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save the pricing.');
    } finally {
      setSavingEstimate(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Pricing"
        description="Subscription plans and the fare estimate used when a customer books a ride."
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
            <p className="font-medium text-destructive">Could not load the pricing</p>
            <p className="mt-1 text-sm text-muted-foreground">{error}</p>
          </div>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Driver subscription plans</CardTitle>
            <CardDescription>
              Drivers pay a flat subscription and keep 100% of every fare. There is no commission.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DataState loading={loading} error={null} empty={plans.length === 0}>
              <div className="space-y-4">
                {plans.map((plan) => (
                  <div
                    key={plan.months}
                    className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor={`plan-${plan.months}`}>
                        {plan.months} month{plan.months > 1 ? 's' : ''}
                      </Label>
                      <p className="text-sm text-muted-foreground">
                        {formatBirr(Math.round(plan.priceBirr / plan.months))} per month ·{' '}
                        {plan.active ? 'active' : 'hidden'}
                      </p>
                    </div>
                    <div className="flex items-end gap-2">
                      <div className="space-y-1.5">
                        <Input
                          id={`plan-${plan.months}`}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          step={50}
                          className="w-32"
                          value={planPrices[plan.months] ?? ''}
                          onChange={(e) =>
                            setPlanPrices((prev) => ({ ...prev, [plan.months]: e.target.value }))
                          }
                          disabled={loading || savingPlans}
                          aria-label={`Price of the ${plan.months} month plan in birr`}
                        />
                        <p className="text-xs text-muted-foreground">ETB</p>
                      </div>
                      <Button
                        size="sm"
                        onClick={() => void savePlan(plan.months)}
                        disabled={loading || savingPlans}
                      >
                        {savingPlans ? <Loader2 className="animate-spin" /> : <Save />}
                        Save
                      </Button>
                    </div>
                  </div>
                ))}
                {planError ? (
                  <p role="alert" className="text-sm text-destructive">
                    {planError}
                  </p>
                ) : null}
              </div>
            </DataState>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Fare estimate</CardTitle>
            <CardDescription>
              The estimate is what customers see before offering their own fare. Drivers bid around it.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="estimate-base">Base fare (ETB)</Label>
                <Input
                  id="estimate-base"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={base}
                  onChange={(e) => setBase(e.target.value)}
                  disabled={loading || savingEstimate}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="estimate-per-km">Per kilometre (ETB)</Label>
                <Input
                  id="estimate-per-km"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={perKm}
                  onChange={(e) => setPerKm(e.target.value)}
                  disabled={loading || savingEstimate}
                />
              </div>
            </div>
            {estimateError ? (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {estimateError}
              </p>
            ) : null}
            <Button
              className="mt-4"
              onClick={() => void saveEstimate()}
              disabled={loading || savingEstimate}
            >
              {savingEstimate ? <Loader2 className="animate-spin" /> : <Save />}
              Save fare pricing
            </Button>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
