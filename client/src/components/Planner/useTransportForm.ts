import { useState } from 'react';

import { useTripStore } from '../../store/tripStore';
import type { Day, Reservation } from '../../types';
import { usesStationRoute } from '../../utils/flightLegs';
import { manualTimeMinutes, manualTransitAnchors, readManualTransit } from '../../utils/manualTransit';
import { toggledTraveler } from './bookingFormModel';
import { externalTransitUrl, type ManualTransitDraft } from './externalTransit';
import {
  blankTransportRoute,
  buildTransportPayload,
  type CarStopForm,
  emptyStationWaypoint,
  emptyWaypoint,
  type EndpointPick,
  readTransportMeta,
  type RouteSeedOptions,
  seedTransportRoute,
  type StationWaypointForm,
  type TransportFields,
  transportFieldsFrom,
  type TransportMetaFields,
  type TransportPayloadOptions,
  type TransportRoute,
  type TransportType,
  transportTypeOf,
  type WaypointForm,
} from './transportEndpoints';

export interface TransportSeedOptions<F extends TransportFields> extends RouteSeedOptions {
  /** The type a saved booking of an unknown type opens as. */
  fallbackType: TransportType;
  /** The day a new booking starts on. */
  dayId: string | number;
  /** The fields a shell keeps beyond the shared ones, read from the saved booking. */
  extraFields?: (src: Reservation, meta: TransportMetaFields) => Omit<F, keyof TransportFields>;
}

/**
 * The transport booking form behind the desktop TransportModal and the phone's
 * transport sheet: the fields, the route rows (flight airports, train or cruise
 * stations, a car's stops), the travellers and the files picked before saving.
 * Each shell decides when to seed it and what to do around a save.
 */
export function useTransportForm<F extends TransportFields>(emptyForm: F) {
  const [form, setForm] = useState<F>({ ...emptyForm });
  // Trains and cruises share the station form: a row of stops, each with its own
  // arrival and departure (#1807).
  const stationRoute = usesStationRoute(form.type);
  // Manual vs Automated (public transit search) creation mode (#1065).
  const [automated, setAutomated] = useState(false);
  const { applyRoute, ...route } = useTransportRoute();
  const { fromPick, toPick, waypoints, trainWaypoints, carStops, setFromPick, setToPick, setTrainWaypoints } = route;
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  // Travelers assigned to this booking (#1517), seeded on open and persisted after the save.
  const [travelerIds, setTravelerIds] = useState<Set<number>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  const [manualTransit, setManualTransit] = useState(false);
  const [manualLinked, setManualLinked] = useState(true);
  const [manualDuration, setManualDuration] = useState('');
  const [manualDistance, setManualDistance] = useState('');

  const set = (field: keyof F, value: string | number) => setForm((prev) => ({ ...prev, [field]: value }));

  const toggleTraveler = (id: number) => setTravelerIds((prev) => toggledTraveler(prev, id));

  /**
   * Fills the form from a saved booking or an import prefill, or empties it for a
   * new booking on `opts.dayId`. The fields, the type and the route rows; the shell
   * seeds the travellers, the files and the mode itself.
   */
  const seed = (src: Reservation | null, days: Day[], opts: TransportSeedOptions<F>) => {
    const manual = src ? readManualTransit(src) : null;
    setManualTransit(!!manual);
    setManualLinked(manual?.active !== false);
    setManualDuration(manual?.duration_minutes != null ? String(manual.duration_minutes) : '');
    setManualDistance(manual?.distance_meters != null ? String(manual.distance_meters / 1000) : '');
    if (src) {
      const meta = readTransportMeta(src);
      const type = transportTypeOf(src.type, opts.fallbackType);
      setForm({ ...transportFieldsFrom(src, days, type), ...opts.extraFields?.(src, meta) } as F);
      applyRoute(seedTransportRoute(src, meta, type, days, opts));
    } else {
      setForm({ ...emptyForm, start_day_id: opts.dayId, end_day_id: opts.dayId });
      applyRoute(blankTransportRoute(opts.dayId));
    }
  };

  const { manualRouteUrl, manualValid, applyManual } = manualFields({
    form,
    manualDuration,
    manualDistance,
    manualLinked,
    manualTransit,
    stationRoute,
    trainWaypoints,
    fromPick,
    toPick,
  });
  const payload = (days: Day[], opts: TransportPayloadOptions) => {
    const data = buildTransportPayload({ form, waypoints, trainWaypoints, fromPick, toPick, carStops }, days, opts);
    applyManual(data);
    return data;
  };

  // The per-leg booking code is only offered where the save actually writes
  // metadata.legs: the same condition, over the waypoints that become endpoints,
  // not over the raw rows. Anywhere else the value would vanish on save (#1943).
  const writesFlightLegs = waypoints.filter((w) => w.airport).length > 2;
  const writesTrainLegs = trainWaypoints.filter((w) => w.location).length > 2;

  /** Carry only the traveller's chosen inputs into the existing editable booking form. */
  const recordExternalRoute = (draft: ManualTransitDraft) => {
    setManualTransit(true);
    setManualLinked(true);
    setManualDuration('');
    setManualDistance('');
    setForm((prev) => ({
      ...prev,
      type: 'transport_other',
      title: `${draft.from.name} → ${draft.to.name}`,
      start_day_id: draft.dayId,
      end_day_id: draft.dayId,
      departure_time: draft.time,
      arrival_time: '',
      notes: [prev.notes, draft.reference].filter(Boolean).join('\n'),
    }));
    setFromPick({ location: draft.from });
    setToPick({ location: draft.to });
    setTrainWaypoints([
      { ...emptyStationWaypoint(draft.dayId), location: draft.from, depTime: draft.time },
      { ...emptyStationWaypoint(draft.dayId), location: draft.to },
    ]);
    setAutomated(false);
  };

  return {
    form,
    setForm,
    set,
    stationRoute,
    automated,
    setAutomated,
    ...route,
    pendingFiles,
    setPendingFiles,
    travelerIds,
    setTravelerIds,
    toggleTraveler,
    isSaving,
    setIsSaving,
    seed,
    payload,
    writesFlightLegs,
    writesTrainLegs,
    recordExternalRoute,
    manualTransit,
    manualLinked,
    setManualLinked,
    manualDuration,
    setManualDuration,
    manualDistance,
    setManualDistance,
    manualValid,
    manualRouteUrl,
  };
}

interface ManualFields {
  form: TransportFields;
  manualDuration: string;
  manualDistance: string;
  manualLinked: boolean;
  manualTransit: boolean;
  stationRoute: boolean;
  trainWaypoints: StationWaypointForm[];
  fromPick: EndpointPick;
  toPick: EndpointPick;
}

function manualFields({
  form,
  manualDuration,
  manualDistance,
  manualLinked,
  manualTransit,
  stationRoute,
  trainWaypoints,
  fromPick,
  toPick,
}: ManualFields) {
  const manualMinutes = manualDuration.trim()
    ? Number(manualDuration)
    : manualTimeMinutes(form.departure_time, form.arrival_time);
  const pickedStations = trainWaypoints.filter((w) => w.location);
  const manualRouteUrl = externalTransitUrl(
    stationRoute ? (pickedStations[0]?.location ?? null) : (fromPick.location ?? null),
    stationRoute ? (pickedStations[pickedStations.length - 1]?.location ?? null) : (toPick.location ?? null)
  );
  const manualHasEnds = stationRoute ? pickedStations.length >= 2 : !!(fromPick.location && toPick.location);
  const manualValid =
    !manualTransit ||
    !manualLinked ||
    (manualHasEnds &&
      !!form.start_day_id &&
      manualMinutes != null &&
      Number.isFinite(manualMinutes) &&
      manualMinutes > 0 &&
      validDistance(manualDistance));
  function applyManual(data: ReturnType<typeof buildTransportPayload>) {
    if (manualTransit && form.type !== 'flight') {
      const endpoints = data.endpoints as Reservation['endpoints'];
      const from = endpoints?.find((e) => e.role === 'from');
      const to = endpoints?.find((e) => e.role === 'to');
      const anchors =
        from?.lat != null && from.lng != null && to?.lat != null && to.lng != null
          ? manualTransitAnchors(
              useTripStore.getState().assignments[String(form.start_day_id)] || [],
              { lat: from.lat, lng: from.lng },
              { lat: to.lat, lng: to.lng }
            )
          : {};
      data.metadata = {
        ...(data.metadata as Record<string, unknown>),
        manual_transit: {
          version: 1,
          active: manualLinked,
          duration_minutes: manualMinutes,
          distance_meters: manualDistance.trim() ? Number(manualDistance) * 1000 : null,
          ...anchors,
        },
      };
    }
  }
  return { manualRouteUrl, manualValid, applyManual };
}

function useTransportRoute() {
  const [fromPick, setFromPick] = useState<EndpointPick>({});
  const [toPick, setToPick] = useState<EndpointPick>({});
  const [waypoints, setWaypoints] = useState<WaypointForm[]>([emptyWaypoint(), emptyWaypoint()]);
  const [trainWaypoints, setTrainWaypoints] = useState<StationWaypointForm[]>([
    emptyStationWaypoint(),
    emptyStationWaypoint(),
  ]);
  // A car keeps its pick-up and return as the frame of the rental and gains the stops
  // in between (#1797): one booking, one continuous drive, several places along it.
  const [carStops, setCarStops] = useState<CarStopForm[]>([]);
  /** Swaps a stop with its neighbour. Purely local: `sequence` is derived on save. */
  const moveCarStop = (index: number, delta: number): void => {
    setCarStops((prev) => {
      const to = index + delta;
      if (to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });
  };

  const applyRoute = (route: TransportRoute) => {
    if (route.waypoints) setWaypoints(route.waypoints);
    if (route.trainWaypoints) setTrainWaypoints(route.trainWaypoints);
    if (route.fromPick) setFromPick(route.fromPick);
    if (route.toPick) setToPick(route.toPick);
    if (route.carStops) setCarStops(route.carStops);
  };

  return {
    applyRoute,
    fromPick,
    setFromPick,
    toPick,
    setToPick,
    waypoints,
    setWaypoints,
    trainWaypoints,
    setTrainWaypoints,
    carStops,
    setCarStops,
    moveCarStop,
  };
}

function validDistance(input: string) {
  if (!input.trim()) return true;
  const distance = Number(input);
  return Number.isFinite(distance) && distance >= 0;
}
