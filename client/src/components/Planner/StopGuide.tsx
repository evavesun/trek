import { getCategoryIcon } from '../shared/categoryIcons';
import { Clock3, Route, Signpost, StickyNote } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from '../../i18n';
import MarkdownText from '../shared/MarkdownText';
import './StopGuide.css';

// Store optional directions as readable first lines so existing note sync,
// export, and older clients still show the directions without a schema change.
export function readGuide(value: string) {
  const match = /^(?:🚇 → ([^\r\n]*)\r?\n)?(?:↗ → ([^\r\n]*)\r?\n)?/.exec(value + '\n');
  return { via: match?.[1] ?? '', exit: match?.[2] ?? '', note: value.slice(match?.[0].length ?? 0) };
}
export function writeGuide({ via, exit, note }: ReturnType<typeof readGuide>) {
  return [via && '🚇 → ' + via, exit && '↗ → ' + exit, note].filter(Boolean).join('\n');
}

export function stopDescription(raw?: string | null, notes?: string | null) {
  const reminder = readGuide(notes ?? '').note.trim();
  if (!reminder || !raw) return raw;
  return raw.startsWith(reminder + ', ') ? raw.slice(reminder.length + 2) : raw === reminder ? null : raw;
}

function useModeName(mode?: string | null) {
  const { t } = useTranslation();
  switch (mode) {
    case 'walking':
      return t('mobileTrip.profileWalking');
    case 'cycling':
      return t('mobileTrip.profileCycling');
    case 'driving':
      return t('mobileTrip.profileDriving');
    case 'transit':
      return t('reservations.type.transit');
    default:
      return '';
  }
}
export function TravelMode({ mode }: { mode?: string | null }) {
  const { t } = useTranslation();
  const label = useModeName(mode);
  return label ? (
    <span>
      {t('tours.estimate.short')} · {label}
    </span>
  ) : null;
}

export function GuideEditor({
  placeholder,
  value,
  onChange,
  id,
  areaClass,
}: {
  value: string;
  onChange: (s: string) => void;
  id?: string;
  areaClass: string;
  placeholder: string;
}) {
  const { t } = useTranslation();
  const guide = readGuide(value);
  return (
    <div className="stop-fields">
      {(['via', 'exit'] as const).map((key) => (
        <label key={key}>
          {key === 'via' ? t('costs.cat.transport') : t('dayplan.stationExit')}
          <input
            type="text"
            value={guide[key]}
            onChange={(e) => onChange(writeGuide({ ...guide, [key]: e.target.value }))}
          />
        </label>
      ))}
      <label className="stop-notes-label">
        {t('places.assignmentNotes')}
        <textarea
        id={id}
        aria-label={t('places.assignmentNotes')}
        className={areaClass}
        rows={3}
        placeholder={placeholder}
        value={guide.note}
        onChange={(e) => onChange(writeGuide({ ...guide, note: e.target.value }))}
        />
      </label>
    </div>
  );
}

export function StopTime({ children }: { children: ReactNode }) {
  return (
    <span className="stop-time">
      <Clock3 aria-hidden size={14} />
      {children}
    </span>
  );
}

export function StopGuide({ notes, mode }: { notes?: string | null; mode?: string | null }) {
  const { t } = useTranslation();
  const { via, exit, note } = readGuide(notes ?? '');
  const modeName = useModeName(mode);
  const ride = via || modeName;
  if (!ride && !exit && !note) return null;
  return (
    <div className="stop-guide">
      {ride && (
        <div className="stop-ride">
          <Route size={15} />
          <span>
            {t('costs.cat.transport')} · {ride}
          </span>
        </div>
      )}
      {exit && (
        <div className="stop-exit">
          <Signpost size={16} />
          <span>
            {t('dayplan.stationExit')} · {exit}
          </span>
        </div>
      )}
      {note && (
        <div className="stop-reminder" title={t('places.assignmentNotes')}>
          <StickyNote size={15} />
          <MarkdownText clamp className="stop-copy">
            {note}
          </MarkdownText>
        </div>
      )}
    </div>
  );
}

export function StopMeta({ children, category }: {
  children?: ReactNode;
  category?: { name?: unknown; icon?: string | null } | null;
}) {
  const { t } = useTranslation();
  const name = typeof category?.name === 'string' ? category.name.trim() : '';
  const Icon = getCategoryIcon(category?.icon);
  if (!children && !name) return null;
  return (
    <div className="stop-meta">
      {children}
      {name && <span className="stop-category">
        <Icon size={14} aria-hidden />
        {name === 'Restaurant' ? t('reservations.type.restaurant') : name}
      </span>}
    </div>
  );
}
