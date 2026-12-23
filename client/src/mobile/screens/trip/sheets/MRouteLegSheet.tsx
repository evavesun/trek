import { createElement } from 'react';
import { routeModeIcon, useRouteModeOptions } from '../../../../components/Planner/routeModes';
import { buildTransitNameIndex } from '../../../../components/Planner/transitLeg';
import type { RouteSegment } from '../../../../types';
import MSheet from '../../../components/MSheet';
import type { MTripSheetsProps } from '../MTripShell';
import { Eyebrow, INNER_CLS, StatBox, TileHeader } from './MTripSheetUi';

/** A computed route has no booking to edit: inspect the exact figures on its connector. */
export default function MRouteLegSheet({ planner, shell }: MTripSheetsProps) {
  const modes = useRouteModeOptions();
  const open = shell.sheet?.id === 'routeLeg';
  const { segment } = (open ? (shell.sheet?.payload ?? {}) : {}) as { segment?: RouteSegment };
  if (!segment) return null;
  const { t } = planner;
  const names = buildTransitNameIndex(planner.assignments, planner.tripAccommodations, planner.reservations);
  const name = (point: [number, number]) => names.get(`${point[0]},${point[1]}`) ?? point.join(', ');
  const mode = segment.mode ?? 'driving';
  const Icon = routeModeIcon(mode);
  const duration = segment.durationText ?? (mode === 'walking' ? segment.walkingText : segment.drivingText);
  const modeLabel = modes.find((option) => option.key === mode)?.label ?? t('transport.title');
  return (
    <MSheet open onClose={shell.closeSheet} variant="card" material="glass" ariaLabel={t('transport.title')}>
      <div className="flex-none px-[18px] pt-4">
        <TileHeader
          icon={createElement(Icon, { size: 19 })}
          title={t('transport.title')}
          sub={modeLabel}
          onClose={shell.closeSheet}
          closeLabel={t('common.close')}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-[18px] pb-[18px]">
        <div className={`mt-3 space-y-3 rounded-[14px] p-3 ${INNER_CLS}`}>
          <div>
            <Eyebrow>{t('transit.from')}</Eyebrow>
            <p className="mt-1 break-words text-body font-semibold">{name(segment.from)}</p>
          </div>
          <div>
            <Eyebrow>{t('transit.to')}</Eyebrow>
            <p className="mt-1 break-words text-body font-semibold">{name(segment.to)}</p>
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          {duration && <StatBox value={duration} label={t('transit.durationLabel')} />}
          {segment.distanceText && <StatBox value={segment.distanceText} label={t('roadtrip.summary.distance')} />}
        </div>
        {segment.noteText && (
          <p className="mt-3 whitespace-pre-wrap break-words text-body text-m-muted">{segment.noteText}</p>
        )}
      </div>
    </MSheet>
  );
}
