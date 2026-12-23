import { buildReservation } from '../../../tests/helpers/factories';
import { render, screen } from '../../../tests/helpers/render';
import GoogleMapsRouteButton from './GoogleMapsRouteButton';
import { externalTransitUrl, savedExternalTransitUrl } from './externalTransit';

it('opens the current saved route in a separate tab, ignoring stale or unsafe note links', () => {
  const res = buildReservation({
    type: 'train',
    metadata: JSON.stringify({ manual_transit: { version: 1, duration_minutes: 22 } }),
    notes: 'https://example.invalid/old-route',
    endpoints: [
      {
        code: null,
        timezone: null,
        local_date: null,
        local_time: null,
        role: 'from',
        sequence: 0,
        name: 'Namba',
        lat: 34.6636037,
        lng: 135.5044048,
      },
      {
        code: null,
        timezone: null,
        local_date: null,
        local_time: null,
        role: 'to',
        sequence: 1,
        name: 'Umeda',
        lat: 34.705398,
        lng: 135.499411,
      },
    ],
  });
  render(<GoogleMapsRouteButton url={savedExternalTransitUrl(res)} />);
  const link = screen.getByRole('link', { name: 'Open route in Google Maps' });
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  const url = new URL(link.getAttribute('href') ?? '');
  expect(url.origin).toBe('https://www.google.com');
  expect(url.searchParams.get('origin')).toBe('34.6636037,135.5044048');
  expect(url.searchParams.get('destination')).toBe('34.705398,135.499411');
  expect(url.searchParams.get('travelmode')).toBe('transit');
});

it('hides the action until both coordinates are present', () => {
  expect(externalTransitUrl({ lat: null, lng: 135 }, { lat: 34, lng: 135 })).toBeNull();
  expect(externalTransitUrl(null, { lat: 34, lng: 135 })).toBeNull();
  render(<GoogleMapsRouteButton url={null} />);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});
