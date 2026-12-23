import { useMemo } from 'react';
import { usePlaceLanguage } from '../../hooks/usePlaceLanguage';
import { useTranslation } from '../../i18n';
import { useAuthStore } from '../../store/authStore';
import { useSettingsStore } from '../../store/settingsStore';
import type { Place } from '../../types';
import PlaceDetailsColumn, { type PlaceDetailsSelection } from './PlaceDetailsColumn';

const ignoreEdit = () => {};

/** Re-open saved provider identity through the same details path as search. */
export default function SavedPlaceDetails({ place }: { place: Place | null }) {
  const { t, locale } = useTranslation();
  const language = usePlaceLanguage();
  const enabled = useAuthStore((s) => s.placesEnrichEnabled);
  const timeFormat = useSettingsStore((s) => s.settings.time_format) || '24h';
  const selection = useMemo<PlaceDetailsSelection | null>(() => {
    const providerId = place?.google_place_id || place?.amap_poi_id || place?.osm_id;
    if (!providerId || place?.lat == null || place?.lng == null) return null;
    const lat = Number(place.lat);
    const lng = Number(place.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { placeId: providerId, lat, lng, name: place.name };
  }, [place?.google_place_id, place?.amap_poi_id, place?.osm_id, place?.lat, place?.lng, place?.name]);

  if (!enabled || !selection) return null;
  return (
    <section data-testid="saved-place-details" className="min-w-0">
      <PlaceDetailsColumn
        selection={selection}
        selectedImageUrl={place?.image_url}
        onPickImage={ignoreEdit}
        onAdoptDescription={ignoreEdit}
        hasDescription={!!place?.description}
        language={language}
        locale={locale}
        timeFormat={timeFormat}
        fluid
        readOnly
        ratingSourceLabel={place?.google_place_id ? 'Google Maps' : undefined}
        t={t}
      />
    </section>
  );
}
