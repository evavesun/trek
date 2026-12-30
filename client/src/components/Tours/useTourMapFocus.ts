import { walkStationsOf, type TourListItem, type TourWaypoint } from '@trek/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { tourRepo } from '../../repo/tourRepo';
import type { Place } from '../../types';
import { parseRenderableRouteGeometry } from '../../utils/routeGeometry';
import type { MapViewProps } from '../Map/mapViewContract';
import { resolveTrackColor } from '../Map/trackColors';

function useWaypoints(
  tripId: number,
  placeId: number | undefined,
  revision: number | undefined,
  entry: number | undefined
) {
  const [answer, setAnswer] = useState<{
    placeId: number;
    revision?: number;
    entry?: number;
    points: TourWaypoint[];
    failed: boolean;
  } | null>(null);
  useEffect(() => {
    if (placeId == null) return;
    const controller = new AbortController();
    void tourRepo
      .detail(tripId, placeId, controller.signal)
      .then((detail) => {
        if (!controller.signal.aborted)
          setAnswer({ placeId, revision, entry, points: detail.waypoints, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswer({ placeId, revision, entry, points: [], failed: true });
      });
    return () => controller.abort();
  }, [tripId, placeId, revision, entry]);
  const currentAnswer =
    answer?.placeId === placeId && answer?.revision === revision && answer?.entry === entry ? answer : null;
  return currentAnswer;
}

interface Options {
  tripId: number;
  selectedDayId: number | null;
  activeTab: string;
  toursEnabled: boolean;
  tours: TourListItem[];
  places: Place[];
  setSelectedPlaceId: (id: number | null) => void;
  selectAssignment: (assignmentId: number | null, placeId?: number | null) => void;
  refit: () => void;
}

/** A temporary view of one saved tour; it never changes the trip's map preferences. */
export function useTourMapFocus(options: Options) {
  const { tripId, selectedDayId, activeTab, toursEnabled, tours, places, setSelectedPlaceId, selectAssignment, refit } =
    options;
  const [context, setContext] = useState<{
    tripId: number;
    dayId: number | null;
    placeId: number;
    assignmentId?: number | null;
    stageKey?: string | null;
    entry: number;
  } | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [centerRequest, requestCenter] = useState(0);
  const [selectedStop, setSelectedStop] = useState<string | null>(null);
  const tour =
    toursEnabled && context?.tripId === tripId && context.dayId === selectedDayId && activeTab === 'plan'
      ? tours.find((item) => item.place_id === context.placeId)
      : undefined;
  const place = tour ? places.find((item) => item.id === tour.place_id) : undefined;
  const placeId = place?.id;
  const revision = tour?.revision;
  useEffect(() => {
    if (context && !tour) {
      setContext(null);
      setDetailsOpen(false);
      setSelectedPlaceId(null);
    }
  }, [context, tour, setSelectedPlaceId]);
  const currentAnswer = useWaypoints(tripId, placeId, revision, context?.entry);
  const mapData = useMemo(() => {
    if (!tour || !place || !context) return null;
    const all = [...(currentAnswer?.points ?? [])].sort((a, b) => a.sequence - b.sequence);
    const start = context.stageKey ? all.findIndex((p) => p.key === context.stageKey) : -1;
    const end = start < 0 ? -1 : all.findIndex((p, i) => i > start && p.stage_end);
    const { line, stops } = tourGeometry(place, places, all.slice(Math.max(start, 0), end < 0 ? undefined : end + 1));
    const color = resolveTrackColor(place);
    return {
      assignmentId: context.assignmentId,
      placeId: place.id,
      name: place.name,
      key: `tour:${tripId}:${place.id}:${context.entry}`,
      places: [] as Place[],
      route: line.length > 1 ? [line] : [],
      routeColors: [{ line: color, casing: color }],
      stops,
      focusPoints: [...line, ...stops.map((stop) => [stop.lat, stop.lng] as [number, number])],
      loading: !currentAnswer,
      failed: currentAnswer?.failed ?? false,
    };
  }, [tour, place, context, places, currentAnswer, tripId]);
  const tourMapFocus = useMemo(
    () =>
      mapData
        ? {
            ...mapData,
            centerRequest,
            selectedStop: mapData.stops.find((stop) => stop.id === selectedStop) ?? null,
          }
        : null,
    [mapData, selectedStop, centerRequest]
  );
  const entryCounter = useRef(0);
  const openTourMap = useCallback(
    (id: number, assignmentId?: number | null, stageKey?: string | null) => {
      setContext({
        tripId,
        dayId: selectedDayId,
        placeId: id,
        assignmentId,
        stageKey,
        entry: ++entryCounter.current,
      });
      setDetailsOpen(false);
      setSelectedStop(null);
      if (assignmentId != null) selectAssignment(assignmentId, id);
      else setSelectedPlaceId(id);
    },
    [tripId, selectedDayId, setSelectedPlaceId, selectAssignment]
  );
  const closeTourMap = () => {
    setContext(null);
    setDetailsOpen(false);
    setSelectedPlaceId(null);
    refit();
  };
  return {
    tourMapFocus,
    openTourMap,
    closeTourMap,
    tourMapDetailsOpen: !tourMapFocus || detailsOpen,
    openTourMapDetails: () => {
      if (placeId == null) return;
      if (context?.assignmentId != null) selectAssignment(context.assignmentId, placeId);
      else setSelectedPlaceId(placeId);
      setDetailsOpen(true);
    },
    closeTourMapDetails: () => {
      setDetailsOpen(false);
      setSelectedPlaceId(null);
    },
    selectTourMapStop: (id: string, inspect = true) => {
      setSelectedStop(id);
      requestCenter((n) => n + 1);
      if (!inspect) {
        setSelectedPlaceId(null);
        return;
      }
      const stop = tourMapFocus?.stops.find((item) => item.id === id);
      if (stop && !stop.linkedPlaceId) setSelectedPlaceId(null);
      if (stop?.linkedPlaceId && places.some((item) => item.id === stop.linkedPlaceId))
        setSelectedPlaceId(stop.linkedPlaceId);
    },
  };
}

export type TourMapFocus = NonNullable<ReturnType<typeof useTourMapFocus>['tourMapFocus']>;

/** Overrides every trip overlay for both map engines and both screen sizes. */
export function tourFocusMapProps(focus: TourMapFocus) {
  return {
    tripId: undefined,
    places: focus.places,
    dayPlaces: [],
    dayOrderMap: {},
    route: focus.route,
    routeColors: focus.routeColors,
    routeWalking: undefined,
    routeSegments: [],
    routeVias: [],
    accessLines: [],
    dayBoundaryControls: undefined,
    roadtripVias: undefined,
    reservations: [],
    visibleConnectionIds: [],
    showTransitRoutes: false,
    dawarichTrack: null,
    pois: [],
    alternativeRoutes: [],
    selectedPlaceId: null,
    selectedPlace: null,
    followSelection: false,
    onMapContextMenu: null,
    onRouteClick: undefined,
    onPlannerWaypointMove: undefined,
    plannerWaypoints: focus.stops,
    selectedPlannerWaypointId: focus.selectedStop?.id ?? null,
    focusPoints: focus.selectedStop
      ? [[focus.selectedStop.lat, focus.selectedStop.lng] as [number, number]]
      : focus.focusPoints,
    centerFocus: !!focus.selectedStop,
    focusKey: `${focus.key}:${focus.stops.length}:${focus.route.length}:${focus.selectedStop?.id ?? ''}:${focus.centerRequest}`,
    assistantGhosts: [],
    assistantRouteLines: [],
    assistantCamera: null,
    assistantPulsePlaceId: null,
  } satisfies Partial<MapViewProps>;
}

function tourGeometry(place: Place, places: Place[], waypoints: TourWaypoint[]) {
  const line = (parseRenderableRouteGeometry(place.route_geometry) ?? []).map(
    ([lat, lng]) => [lat, lng] as [number, number]
  );
  const points = walkStationsOf(
    waypoints
      .filter(
        (point) =>
          Number.isFinite(point.lat) &&
          Number.isFinite(point.lng) &&
          Math.abs(point.lat) <= 90 &&
          Math.abs(point.lng) <= 180
      )
      .sort((a, b) => a.sequence - b.sequence)
  );
  const byId = new Map(places.map((item) => [item.id, item]));
  const stops = points.map((point, index) => ({
    id: point.key || `tour-stop-${point.sequence ?? index}`,
    lat: point.lat,
    lng: point.lng,
    name: point.name || byId.get(point.linked_place_id ?? 0)?.name || `${index + 1}`,
    label: String(index + 1),
    linkedPlaceId: point.linked_place_id,
    stay: point.stay_minutes,
    hours: point.opening_hours,
  }));
  return { line, stops };
}
