import { act, renderHook, waitFor } from '@testing-library/react';
import type { TourListItem, TourWaypoint } from '@trek/shared';
import { assert } from 'vitest';
import { buildPlace } from '../../../tests/helpers/factories';
import { tourFocusMapProps, useTourMapFocus } from '../../components/Tours/useTourMapFocus';
import { tourRepo } from '../../repo/tourRepo';

vi.mock('../../repo/tourRepo', () => ({ tourRepo: { detail: vi.fn() } }));
const place = buildPlace({ id: 42, name: 'Umeda walk', route_geometry: '[[34.7,135.5,10],[34.71,135.51,15]]' });
const linked = buildPlace({ id: 7, name: 'Department store' });
const tour = { place_id: 42, revision: 1 } as TourListItem;
const points = [
  { key: 'a', lat: 34.7, lng: 135.5, role: 'start', sequence: 0, linked_place_id: 7 },
  { key: 'shape', lat: 34.705, lng: 135.505, role: 'via', sequence: 1, shaping: true },
  { key: 'b', lat: 34.71, lng: 135.51, role: 'end', sequence: 2, name: 'Cafe' },
] as TourWaypoint[];
function options() {
  return {
    tripId: 1,
    selectedDayId: 3 as number | null,
    activeTab: 'plan',
    toursEnabled: true,
    tours: [tour],
    places: [place, linked, buildPlace({ id: 99 })],
    setSelectedPlaceId: vi.fn(),
    selectAssignment: vi.fn(),
    refit: vi.fn(),
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(tourRepo.detail).mockResolvedValue({ tour, waypoints: points });
});
describe('tour map focus', () => {
  it('shows only the saved line and numbered stops, preserving linked names and omitting shaping points', async () => {
    const props = options();
    const { result } = renderHook(() => useTourMapFocus(props));
    act(() => result.current.openTourMap(42));
    expect(result.current.tourMapDetailsOpen).toBe(false);
    await waitFor(() => expect(result.current.tourMapFocus?.loading).toBe(false));
    const focus = result.current.tourMapFocus;
    assert.ok(focus);
    expect(focus.route).toEqual([
      [
        [34.7, 135.5],
        [34.71, 135.51],
      ],
    ]);
    expect(focus.stops.map((stop) => [stop.name, stop.label])).toEqual([
      ['Department store', '1'],
      ['Cafe', '2'],
    ]);
    expect(tourFocusMapProps(focus)).toMatchObject({
      places: [],
      reservations: [],
      pois: [],
      routeSegments: [],
      routeVias: [],
      showTransitRoutes: false,
      dawarichTrack: null,
      alternativeRoutes: [],
      assistantGhosts: [],
      assistantRouteLines: [],
      assistantCamera: null,
      tripId: undefined,
    });
  });
  it('keeps the tour map when a stop or details are inspected, then restores the original map on exit', async () => {
    const props = options();
    const { result } = renderHook(() => useTourMapFocus(props));
    act(() => result.current.openTourMap(42));
    await waitFor(() => expect(result.current.tourMapFocus?.stops).toHaveLength(2));
    const key = result.current.tourMapFocus?.key;
    act(() => result.current.selectTourMapStop('a'));
    expect(props.setSelectedPlaceId).toHaveBeenLastCalledWith(7);
    expect(result.current.tourMapFocus?.key).toBe(key);
    act(() => result.current.openTourMapDetails());
    expect(result.current.tourMapDetailsOpen).toBe(true);
    expect(props.setSelectedPlaceId).toHaveBeenLastCalledWith(42);
    act(() => result.current.closeTourMapDetails());
    expect(result.current.tourMapFocus?.key).toBe(key);
    act(() => result.current.closeTourMap());
    expect(result.current.tourMapFocus).toBeNull();
    expect(props.refit).toHaveBeenCalledOnce();
  });
  it.each(['day', 'trip', 'tab', 'deleted', 'disabled'])('leaves focus when its %s context changes', async (reason) => {
    const props = options();
    const { result, rerender } = renderHook((p) => useTourMapFocus(p), { initialProps: props });
    act(() => result.current.openTourMap(42));
    await waitFor(() => expect(result.current.tourMapFocus?.loading).toBe(false));
    const changed = {
      ...props,
      ...(reason === 'day' ? { selectedDayId: 4 } : {}),
      ...(reason === 'trip' ? { tripId: 2 } : {}),
      ...(reason === 'tab' ? { activeTab: 'roadtrip' } : {}),
      ...(reason === 'deleted' ? { tours: [] } : {}),
      ...(reason === 'disabled' ? { toursEnabled: false } : {}),
    };
    rerender(changed);
    expect(result.current.tourMapFocus).toBeNull();
    rerender(props);
    expect(result.current.tourMapFocus).toBeNull();
  });
  it('keeps saved geometry if stops fail, and retries on an explicit reopen', async () => {
    vi.mocked(tourRepo.detail).mockRejectedValueOnce(new Error('offline'));
    const props = options();
    const { result } = renderHook(() => useTourMapFocus(props));
    act(() => result.current.openTourMap(42));
    await waitFor(() => expect(result.current.tourMapFocus?.failed).toBe(true));
    expect(result.current.tourMapFocus?.route).toHaveLength(1);
    act(() => result.current.openTourMap(42));
    await waitFor(() => expect(result.current.tourMapFocus?.stops).toHaveLength(2));
    expect(tourRepo.detail).toHaveBeenCalledTimes(2);
  });
  it('retains the exact day assignment when opening details from a repeated tour visit', async () => {
    const props = options();
    const { result } = renderHook(() => useTourMapFocus(props));
    act(() => result.current.openTourMap(42, 321));
    await waitFor(() => expect(result.current.tourMapFocus?.loading).toBe(false));
    act(() => result.current.openTourMapDetails());
    expect(props.selectAssignment).toHaveBeenLastCalledWith(321, 42);
  });
  it('ignores an old request after switching tours', async () => {
    let finish!: (value: Awaited<ReturnType<typeof tourRepo.detail>>) => void;
    vi.mocked(tourRepo.detail).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const props = options();
    props.tours.push({ ...tour, place_id: 43 });
    props.places.push(buildPlace({ ...place, id: 43, name: 'Second tour' }));
    const { result } = renderHook(() => useTourMapFocus(props));
    act(() => result.current.openTourMap(42));
    act(() => result.current.openTourMap(43));
    await waitFor(() => expect(result.current.tourMapFocus?.loading).toBe(false));
    await act(async () => finish({ tour, waypoints: [] }));
    expect(result.current.tourMapFocus?.placeId).toBe(43);
    expect(result.current.tourMapFocus?.stops).toHaveLength(2);
  });
  it('numbers a loop start only once and does not rebuild its line when a stop is selected', async () => {
    vi.mocked(tourRepo.detail).mockResolvedValue({
      tour,
      waypoints: [...points, { ...points[0], key: 'end', sequence: 3, role: 'end' }],
    });
    const props = options();
    const { result } = renderHook(() => useTourMapFocus(props));
    act(() => result.current.openTourMap(42));
    await waitFor(() => expect(result.current.tourMapFocus?.stops).toHaveLength(2));
    const route = result.current.tourMapFocus?.route;
    const frame = result.current.tourMapFocus?.focusPoints;
    act(() => result.current.selectTourMapStop('b'));
    expect(result.current.tourMapFocus?.route).toBe(route);
    expect(result.current.tourMapFocus?.focusPoints).toBe(frame);
    assert.ok(result.current.tourMapFocus);
    const selected = tourFocusMapProps(result.current.tourMapFocus);
    expect(selected.centerFocus).toBe(true);
    act(() => result.current.selectTourMapStop('b'));
    assert.ok(result.current.tourMapFocus);
    expect(tourFocusMapProps(result.current.tourMapFocus).focusKey).not.toBe(selected.focusKey);
  });
});
