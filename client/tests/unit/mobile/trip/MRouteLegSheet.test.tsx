import { describe, expect, it, vi } from 'vitest';
import MRouteLegSheet from '../../../../src/mobile/screens/trip/sheets/MRouteLegSheet';
import type { Assignment, RouteSegment } from '../../../../src/types';
import { buildPlanner, buildShell } from '../../../helpers/mobileTrip';
import { fireEvent, render, screen } from '../../../helpers/render';

const segment: RouteSegment = {
  from: [34, 135],
  to: [35, 136],
  mid: [34.5, 135.5],
  distance: 46600,
  duration: 2460,
  mode: 'driving',
  walkingText: '10 h',
  drivingText: '41 min',
  distanceText: '46.6 km',
};

describe('route connector inspection', () => {
  it('shows the selected endpoints and exact connector figures without mutation controls', () => {
    const planner = buildPlanner({
      assignments: { '1': [{ place: { name: 'Airport', lat: 35, lng: 136 } } as Assignment] },
      tripAccommodations: [{ place_name: 'Hotel', place_lat: 34, place_lng: 135 }] as never,
    });
    const closeSheet = vi.fn();
    render(
      <MRouteLegSheet
        planner={planner}
        shell={buildShell({ sheet: { id: 'routeLeg', payload: { segment } }, closeSheet })}
      />
    );
    expect(screen.getByText('Hotel')).toBeInTheDocument();
    expect(screen.getByText('Airport')).toBeInTheDocument();
    expect(screen.getByText('41 min')).toBeInTheDocument();
    expect(screen.getByText('46.6 km')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
    expect(closeSheet).toHaveBeenCalledOnce();
  });

  it('keeps the selected mode, zero distance and plugin notes rather than substituting driving estimates', () => {
    render(
      <MRouteLegSheet
        planner={buildPlanner()}
        shell={buildShell({
          sheet: {
            id: 'routeLeg',
            payload: {
              segment: {
                ...segment,
                mode: 'walking',
                durationText: '0 min',
                distanceText: '0 m',
                noteText: 'Route reference',
              },
            },
          },
        })}
      />
    );
    expect(screen.getByText('0 min')).toBeInTheDocument();
    expect(screen.getByText('0 m')).toBeInTheDocument();
    expect(screen.getByText('Route reference')).toBeInTheDocument();
    expect(screen.queryByText('41 min')).not.toBeInTheDocument();
  });
});
