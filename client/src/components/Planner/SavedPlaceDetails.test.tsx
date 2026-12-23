import { render, screen, waitFor } from '@testing-library/react';
import type { MapsPlaceEnrichmentResult } from '@trek/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPlace } from '../../../tests/helpers/factories';
import { useAuthStore } from '../../store/authStore';
import { __clearEnrichmentCacheForTests } from './placeEnrichment';
import SavedPlaceDetails from './SavedPlaceDetails';

const placeEnrichment = vi.fn();
vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>();
  return {
    ...actual,
    mapsApi: { ...actual.mapsApi, placeEnrichment: (...args: unknown[]) => placeEnrichment(...args) },
  };
});

const saved = buildPlace({
  id: 94,
  name: 'Osaka Castle',
  google_place_id: 'ChIJ_TooXM3gAGARQR6hXH3QAQ8',
  osm_id: null,
  lat: 34.6872571,
  lng: 135.5258546,
  image_url: null,
  description: '',
});
const answer: MapsPlaceEnrichmentResult = {
  rating: { value: 4.4, count: 1200 },
  facts: [],
  photos: [
    {
      key: 'castle~p0',
      url: '/api/maps/place-photo/castle~p0/bytes',
      attribution: 'Castle Photographer',
      source: 'wikimedia',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Castle.jpg',
      license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    },
  ],
  description: {
    text: 'A castle with a museum and gardens.',
    source: 'wikipedia',
    sourceUrl: 'https://en.wikipedia.org/wiki/Osaka_Castle',
    license: 'CC BY-SA 4.0',
  },
};

beforeEach(() => {
  placeEnrichment.mockReset().mockResolvedValue(answer);
  useAuthStore.setState({ placesEnrichEnabled: true });
  sessionStorage.clear();
  __clearEnrichmentCacheForTests();
});

describe('saved place provider details', () => {
  it('shows rating, source, description and credited photos without a saved cover', async () => {
    render(<SavedPlaceDetails place={saved} />);
    expect(await screen.findByText('4.4')).toBeInTheDocument();
    expect(screen.getByText('Google Maps')).toBeInTheDocument();
    expect(screen.getByText('A castle with a museum and gardens.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Castle Photographer' })).toHaveAttribute('src', answer.photos[0].url);
    expect(screen.getByRole('link', { name: 'Castle Photographer' })).toHaveAttribute(
      'href',
      answer.photos[0].sourceUrl
    );
    expect(screen.getByRole('link', { name: 'CC BY-SA 4.0' })).toHaveAttribute('href', answer.photos[0].licenseUrl);
    expect(screen.queryByRole('button', { name: /select image|use this text/i })).not.toBeInTheDocument();
  });

  it('loads from saved identity again after a fresh page session', async () => {
    const first = render(<SavedPlaceDetails place={saved} />);
    await screen.findByText('4.4');
    first.unmount();
    sessionStorage.clear();
    __clearEnrichmentCacheForTests();
    render(<SavedPlaceDetails place={saved} />);
    await screen.findByText('4.4');
    expect(placeEnrichment).toHaveBeenCalledTimes(2);
    expect(placeEnrichment.mock.calls[1][0]).toMatchObject({
      placeId: saved.google_place_id,
      name: saved.name,
      lat: saved.lat,
      lng: saved.lng,
    });
  });

  it('does not call providers when the administrator disables enrichment', () => {
    useAuthStore.setState({ placesEnrichEnabled: false });
    const { container } = render(<SavedPlaceDetails place={saved} />);
    expect(container).toBeEmptyDOMElement();
    expect(placeEnrichment).not.toHaveBeenCalled();
  });

  it('clears the previous answer when another saved place is opened', async () => {
    const { rerender } = render(<SavedPlaceDetails place={saved} />);
    await screen.findByText('4.4');
    let settle: (value: MapsPlaceEnrichmentResult) => void = () => {};
    placeEnrichment.mockReturnValue(
      new Promise<MapsPlaceEnrichmentResult>((resolve) => {
        settle = resolve;
      })
    );
    rerender(
      <SavedPlaceDetails place={{ ...saved, id: 95, name: 'Another place', google_place_id: 'ChIJ_another' }} />
    );
    await waitFor(() => expect(screen.queryByText('4.4')).not.toBeInTheDocument());
    settle({ photos: [], facts: [], description: null });
    await waitFor(() => expect(placeEnrichment).toHaveBeenCalledTimes(2));
  });
});
