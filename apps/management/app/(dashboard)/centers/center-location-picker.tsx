'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { Button, Label } from '@archmage/ui';
import { Loader2, MapPin } from 'lucide-react';
import { geocodeAddressAction } from '@/app/actions/courier.actions';

const CenterLocationMapInner = dynamic(() => import('./center-location-map-inner'), {
  ssr: false,
  loading: () => (
    <div className="flex h-72 w-full items-center justify-center rounded-md border bg-muted/30 text-sm text-muted-foreground">
      Loading map…
    </div>
  )
});

function toCoord(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

type CenterLocationPickerProps = {
  address: string;
  lat: unknown;
  lng: unknown;
  onCoordsChange: (lat: number, lng: number) => void;
  onGeocodeMessage?: (message: string | null, variant?: 'error' | 'success') => void;
  styleClasses: {
    parentDiv: string;
    labelClassName: string;
    inputClassName: string;
  };
};

export default function CenterLocationPicker({
  address,
  lat,
  lng,
  onCoordsChange,
  onGeocodeMessage,
  styleClasses
}: CenterLocationPickerProps) {
  const [geocoding, setGeocoding] = React.useState(false);
  const [flyKey, setFlyKey] = React.useState(0);
  const [mapVisible, setMapVisible] = React.useState(
    () => toCoord(lat) != null && toCoord(lng) != null
  );

  const latN = toCoord(lat);
  const lngN = toCoord(lng);

  const findOnMap = async () => {
    const q = address.trim();
    if (q.length < 3) {
      onGeocodeMessage?.('Enter an address (at least 3 characters) first.', 'error');
      return;
    }
    try {
      setGeocoding(true);
      onGeocodeMessage?.(null);
      const res = await geocodeAddressAction(q);
      if (!res.success) {
        onGeocodeMessage?.(res.message || 'Could not find that address.', 'error');
        setMapVisible(true);
        return;
      }
      onCoordsChange(res.data.lat, res.data.lng);
      setMapVisible(true);
      setFlyKey((k) => k + 1);
      onGeocodeMessage?.(`Pinned near: ${res.data.displayName}`, 'success');
    } catch (error: unknown) {
      onGeocodeMessage?.(
        error instanceof Error ? error.message : 'Geocoding failed.',
        'error'
      );
    } finally {
      setGeocoding(false);
    }
  };

  const onPick = (nextLat: number, nextLng: number) => {
    onCoordsChange(
      Math.round(nextLat * 1e6) / 1e6,
      Math.round(nextLng * 1e6) / 1e6
    );
    setMapVisible(true);
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <div className={styleClasses.parentDiv}>
        <Label className={styleClasses.labelClassName}>Map pin</Label>
        <div className={`${styleClasses.inputClassName} flex flex-col gap-2`}>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="gap-1.5"
              disabled={geocoding}
              onClick={() => void findOnMap()}
            >
              {geocoding ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <MapPin className="h-4 w-4" />
              )}
              Find on map
            </Button>
            {!mapVisible ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setMapVisible(true)}
              >
                Show map
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Enter an address, then Find on map. Drag the pin or click the map to set the exact
            spot — latitude and longitude update automatically.
          </p>
        </div>
      </div>

      {mapVisible ? (
        <div className="overflow-hidden rounded-md border">
          <CenterLocationMapInner lat={latN} lng={lngN} flyKey={flyKey} onPick={onPick} />
        </div>
      ) : null}
    </div>
  );
}
