import { useEffect } from 'react';
import { useMap } from 'react-leaflet';
export default function MapCameraSnapshot({
  onChange,
}: {
  onChange: (center: [number, number], zoom: number) => void;
}) {
  const map = useMap();
  useEffect(() => {
    const save = () => {
      const center = map.getCenter();
      onChange([center.lat, center.lng], map.getZoom());
    };
    map.whenReady(save);
    map.on('moveend zoomend', save);
    return () => {
      map.off('moveend zoomend', save);
    };
  }, [map, onChange]);
  return null;
}
