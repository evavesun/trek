import type userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useAuthStore } from '../../src/store/authStore';
import { useSettingsStore } from '../../src/store/settingsStore';
import { useTripStore } from '../../src/store/tripStore';
import { buildAdmin, buildDay, buildTrip } from './factories';
import { server } from './msw/server';
import { screen, within } from './render';
import { resetAllStores, seedStore } from './store';
export const day = buildDay({ id: 1, trip_id: 1, date: '2025-06-15', title: 'Day in Paris' });

export const defaultProps = {
  day,
  days: [day],
  places: [],
  categories: [],
  tripId: 1,
  assignments: {},
  reservations: [],
  lat: null,
  lng: null,
  onClose: vi.fn(),
  onAccommodationChange: vi.fn(),
};

export function setupDayDetails() {
  resetAllStores();
  vi.clearAllMocks();
  server.use(
    http.get('/api/weather/detailed', () => HttpResponse.json({ error: true })),
    http.get('/api/trips/1/accommodations', () => HttpResponse.json({ accommodations: [] }))
  );
  seedStore(useAuthStore, { user: buildAdmin(), isAuthenticated: true });
  seedStore(useTripStore, { trip: buildTrip({ id: 1 }) });
  seedStore(useSettingsStore, {
    settings: { time_format: '24h', temperature_unit: 'celsius', blur_booking_codes: false },
  });
}

/** The stay picker filters by category through a pill that opens its list; this picks one entry of it. */
export async function pickStayCategory(user: ReturnType<typeof userEvent.setup> | typeof userEvent, name: string) {
  await user.click(screen.getByRole('button', { name: /^Category:/ }));
  await user.click(within(screen.getByRole('group', { name: 'Category' })).getByRole('button', { name }));
}
