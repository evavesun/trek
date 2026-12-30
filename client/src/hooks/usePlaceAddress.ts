import { useEffect, useState } from 'react';
import { reverseGeocodeRepo } from '../repo/reverseGeocodeRepo';
import type { Place } from '../types';
import { usePlaceLanguage } from './usePlaceLanguage';

const addresses = new Map<string, string>();

export function usePlaceAddress(place?: Pick<Place, 'address' | 'lat' | 'lng'> | null) {
  const lang = usePlaceLanguage();
  const saved = place?.address?.trim();
  const lat = place?.lat;
  const lng = place?.lng;
  const key = JSON.stringify([lat, lng, lang]);
  const [result, setResult] = useState<{ key: string; value: string } | null>(null);
  const cached = addresses.get(key);
  const value = saved || cached || (result?.key === key ? result.value : '');
  const located = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
  useEffect(() => {
    if (!located || saved || cached) return;
    let active = true;
    const lookup = async () => {
      let address = '';
      try {
        address = await reverseGeocodeRepo.address(lat, lng, lang);
      } catch {
        // Keep the coordinates visible when offline.
      }
      if (!active) return;
      if (address) {
        if (addresses.size >= 250) addresses.clear();
        addresses.set(key, address);
      }
      setResult({ key, value: address });
    };
    const timer = setTimeout(() => void lookup(), 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [located, saved, cached, key, lat, lng, lang]);
  return { address: value, pending: located && !value && result?.key !== key };
}
