import { act, renderHook } from '@testing-library/react';
import type React from 'react';
import { TranslationProvider } from '../../src/i18n/TranslationContext';
import { useTripPlanner } from '../../src/pages/tripPlanner/useTripPlanner';
import { useSettingsStore } from '../../src/store/settingsStore';
import { useTripStore, type TripStoreState } from '../../src/store/tripStore';
import type { Settings } from '../../src/types';
import { buildTrip } from './factories';
import type { PlannerActions } from './plannerActions';
export function wrapper({ children }: { children: React.ReactNode }) {
  return <TranslationProvider>{children}</TranslationProvider>;
}

/** Mount the hook and let the bootstrap effects (addons, config, roster, …) settle. */
export async function renderPlanner() {
  const rendered = renderHook(() => useTripPlanner(), { wrapper });
  await act(async () => {
    await Promise.resolve();
  });
  return rendered;
}

/** Patch settings without dropping the defaults the providers read (language, …). */
export function setSettings(patch: Partial<Settings>) {
  useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, ...patch } });
}

/** Seed the trip store with a trip + the mocked actions the hook snapshots on mount. */
export function seedPlannerTrip(actions: PlannerActions, extra: Partial<TripStoreState> = {}) {
  const trip = buildTrip({ id: 42, title: 'Kyoto' });
  useTripStore.setState({
    trip,
    isLoading: false,
    days: [],
    places: [],
    assignments: {},
    reservations: [],
    ...(actions as unknown as Partial<TripStoreState>),
    ...extra,
  } as Partial<TripStoreState>);
  return trip;
}
