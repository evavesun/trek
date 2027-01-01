import { forbidden } from '../common/domain-error';
import type { Archive } from './trip-archive';
import type { PermissionKey, TripTransferMode } from '@trek/shared';

/** Checked against the decoded sections, both at preview and inside the write transaction. */
export async function transferRights(
  source: Archive,
  mode: TripTransferMode,
  can: (key: PermissionKey) => Promise<boolean>,
) {
  const required = new Set<PermissionKey>();
  const replace = mode === 'replace';
  for (const section of source.sections) {
    switch (section) {
      case 'plan':
        required.add('day_edit');
        required.add('place_edit');
        if (replace || source.rows.reservations?.length) required.add('reservation_edit');
        break;
      case 'pictures':
        if (source.pictures?.some((picture) => picture.id !== 0)) required.add('place_edit');
        break;
      case 'album':
        // The importer creates their own private journey, never a public journal link.
        break;
      case 'notes':
        required.add('collab_edit');
        break;
      case 'todos':
      case 'packing':
      case 'private':
        required.add('packing_edit');
        break;
      case 'money':
        required.add('budget_edit');
        break;
      case 'files':
        required.add('file_upload');
        if (replace) required.add('file_delete');
        break;
      default:
        throw forbidden('Unsupported trip section');
    }
  }
  await Promise.all(
    [...required].map(async (permission) => {
      if (!(await can(permission))) throw forbidden('No permission to import this section', { permission });
    }),
  );
  // A member may edit the schedule without being allowed to rename the trip or change its cover.
  const keepSettings = replace && source.sections.includes('plan') && !(await can('trip_edit'));
  const keepCover = !!source.pictures?.some((photo) => !photo.id) && !(await can('trip_cover_upload'));
  return { keepSettings, keepCover };
}
