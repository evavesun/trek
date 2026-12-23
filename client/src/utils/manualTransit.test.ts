import { describe, expect, it } from 'vitest';
import { buildAssignment, buildPlace, buildReservation } from '../../tests/helpers/factories';
import { getTransportForDay } from './dayMerge';
import {
  manualTimeMinutes,
  manualTransitAnchors,
  manualTransitForLeg,
  manualTransitSegment,
  readManualTransit,
} from './manualTransit';

const from = { lat: 34.66, lng: 135.43 };
const to = { lat: 34.69, lng: 135.49 };
const record = (
  metadata = {
    manual_transit: {
      version: 1,
      duration_minutes: 35,
      distance_meters: 10100,
      from_assignment_id: 10,
      to_assignment_id: 20,
    },
  }
) =>
  buildReservation({
    id: 90,
    type: 'transport_other',
    day_id: 2,
    end_day_id: 2,
    metadata: JSON.stringify(metadata),
    endpoints: [
      { role: 'from', sequence: 0, name: 'Hotel', ...from },
      { role: 'to', sequence: 1, name: 'Station', ...to },
    ] as never,
  });

describe('manual transit connectors', () => {
  it('uses saved figures and a transit icon, with unit conversion and no guessed distance', () => {
    expect(manualTransitSegment(record(), from, to)).toMatchObject({
      mode: 'transit',
      durationText: '35 min',
      distanceText: '10.1 km',
      manualTransitReservationId: 90,
    });
    expect(manualTransitSegment(record(), from, to, 'imperial').distanceText).toBe('6.3 mi');
    const noDistance = record({ manual_transit: { version: 1, duration_minutes: 35, distance_meters: null } } as never);
    expect(manualTransitSegment(noDistance, from, to).distanceText).toBe('');
  });

  it('matches the day, direction and assignment instances, including a reload from JSON', () => {
    const r = JSON.parse(JSON.stringify(record()));
    expect(manualTransitForLeg([r], 2, from, to, { originId: 10, targetId: 20 })?.id).toBe(90);
    expect(manualTransitForLeg([r], 3, from, to, { originId: 10, targetId: 20 })).toBeUndefined();
    expect(manualTransitForLeg([r], 2, to, from, { originId: 20, targetId: 10 })).toBeUndefined();
    expect(manualTransitForLeg([r], 2, from, to, { originId: 30, targetId: 20 })).toBeUndefined();
    expect(manualTransitForLeg([r], 2, from, to, { originId: 10, targetId: 40 })).toBeUndefined();
  });

  it('keeps the record out of the itinerary and route waypoints; disabling restores normal routing', () => {
    const r = record();
    expect(
      getTransportForDay({
        reservations: [r],
        dayId: 2,
        dayAssignmentIds: [],
        days: [{ id: 2 }],
        inlineManualTransit: true,
      })
    ).toEqual([]);
    expect(getTransportForDay({ reservations: [r], dayId: 2, dayAssignmentIds: [], days: [{ id: 2 }] })).toEqual([r]);
    const inactive = { ...r, metadata: JSON.stringify({ manual_transit: { ...readManualTransit(r), active: false } }) };
    expect(manualTransitForLeg([inactive], 2, from, to, { originId: 10, targetId: 20 })).toBeUndefined();
    expect(
      getTransportForDay({
        reservations: [inactive],
        dayId: 2,
        dayAssignmentIds: [],
        days: [{ id: 2 }],
        inlineManualTransit: true,
      })
    ).toEqual([]);
  });

  it('recognises earlier external-query records without inventing missing figures', () => {
    const legacy = buildReservation({
      type: 'transport_other',
      metadata: null,
      notes: 'Reference: https://www.google.com/maps/dir/?api=1',
      reservation_time: '2027-05-27T09:00',
      reservation_end_time: '2027-05-27T09:35',
    });
    expect(readManualTransit(legacy)).toMatchObject({ duration_minutes: 35, distance_meters: null });
    expect(readManualTransit({ ...legacy, type: 'train' })).toMatchObject({ duration_minutes: 35 });
    expect(readManualTransit({ ...legacy, type: 'flight' })).toBeNull();
    expect(readManualTransit({ ...legacy, notes: '', metadata: 'null' })).toBeNull();
    expect(readManualTransit({ ...legacy, notes: '', metadata: '{bad' })).toBeNull();
    expect(manualTimeMinutes('23:50', '00:20')).toBeNull();
    expect(manualTimeMinutes('2027-05-27T23:50', '2027-05-28T00:20')).toBe(30);
  });

  it('pins a unique adjacent pair across notes, and refuses ambiguous repeated pairs', () => {
    const a = buildAssignment({ id: 10, order_index: 0, place: buildPlace(from) });
    const b = buildAssignment({ id: 20, order_index: 1, place: buildPlace(to) });
    expect(manualTransitAnchors([a, b], from, to)).toEqual({ from_assignment_id: 10, to_assignment_id: 20 });
    expect(
      manualTransitAnchors([a, b, { ...a, id: 30, order_index: 2 }, { ...b, id: 40, order_index: 3 }], from, to)
    ).toEqual({ ambiguous: true });
    const ambiguous = record({
      manual_transit: { version: 1, duration_minutes: 35, distance_meters: 10100, ambiguous: true },
    } as never);
    expect(manualTransitForLeg([ambiguous], 2, from, to)).toBeUndefined();
  });
});
