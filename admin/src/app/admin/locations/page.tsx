'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Loader2, Plus, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DataState, PageHeader } from '@/components/admin/ui';
import { apiFetch } from '@/lib/api';

interface LocationRow {
  id: number;
  name: string;
  lat: number;
  lng: number;
  active: boolean;
}

export default function LocationsPage() {
  const [locations, setLocations] = React.useState<LocationRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [name, setName] = React.useState('');
  const [lat, setLat] = React.useState('');
  const [lng, setLng] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ locations: LocationRow[] }>('/admin/locations');
      setLocations(data.locations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the locations.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function addLocation(event: React.FormEvent) {
    event.preventDefault();
    const latValue = Number(lat);
    const lngValue = Number(lng);

    if (name.trim().length < 2) {
      setFormError('Give the place a name.');
      return;
    }
    if (!Number.isFinite(latValue) || latValue < -90 || latValue > 90) {
      setFormError('Latitude must be between -90 and 90.');
      return;
    }
    if (!Number.isFinite(lngValue) || lngValue < -180 || lngValue > 180) {
      setFormError('Longitude must be between -180 and 180.');
      return;
    }

    setFormError(null);
    setSaving(true);
    try {
      await apiFetch('/admin/locations', {
        method: 'POST',
        body: { name: name.trim(), lat: latValue, lng: lngValue },
      });
      toast.success(`${name.trim()} added to the places list.`);
      setName('');
      setLat('');
      setLng('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save the location.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Locations"
        description="The places customers can choose as a pick-up or drop-off point."
        action={
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? 'animate-spin' : undefined} />
            Refresh
          </Button>
        }
      />

      <div className="space-y-6 p-4 sm:p-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add a place</CardTitle>
            <CardDescription>
              Adding a place with the same name updates its coordinates.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={addLocation} className="space-y-4" noValidate>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="location-name">Name</Label>
                  <Input
                    id="location-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Lideta"
                    disabled={saving}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="location-lat">Latitude</Label>
                  <Input
                    id="location-lat"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    value={lat}
                    onChange={(e) => setLat(e.target.value)}
                    placeholder="9.019"
                    disabled={saving}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="location-lng">Longitude</Label>
                  <Input
                    id="location-lng"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    value={lng}
                    onChange={(e) => setLng(e.target.value)}
                    placeholder="38.747"
                    disabled={saving}
                  />
                </div>
              </div>
              {formError ? (
                <p role="alert" className="text-sm text-destructive">
                  {formError}
                </p>
              ) : null}
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="animate-spin" /> : <Plus />}
                Add place
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-0">
            <DataState
              loading={loading}
              error={error}
              empty={locations.length === 0}
              onRetry={() => void load()}
              emptyTitle="No places yet"
              emptyDescription="Add the first pick-up point to get started."
            >
              <ul className="divide-y">
                {locations.map((location) => (
                  <li
                    key={location.id}
                    className="flex items-center justify-between gap-4 p-4 text-sm"
                  >
                    <span className="font-medium">{location.name}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
                    </span>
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
