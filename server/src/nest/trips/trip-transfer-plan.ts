import {
  TRANSFER_TABLES,
  TRIP_ROWS,
  type SectionTable,
  type TransferRow as Row,
} from '../../db/repositories/_shared/trip-transfer';
import { DomainError } from '../common/domain-error';
import { sourceNamespace, type Archive, type Target } from './trip-archive';
import type { TripTransferMode } from '@trek/shared';

const match: Record<SectionTable, string> = {
  categories: 'name',
  tags: 'name',
  days: 'day_number',
  places: 'name lat lng',
  place_tags: 'place_id tag_id',
  tours: 'place_id',
  tour_waypoints: 'place_id sequence',
  tour_obstacle_reviews: 'place_id obstacle_key',
  tour_packing_links: 'place_id',
  day_accommodations: 'place_id start_day_id end_day_id',
  day_assignments: 'day_id place_id tour_stage_key assignment_time',
  day_notes: 'day_id text time',
  roadtrip_preferences: 'key',
  roadtrip_day_boundaries: 'day_number',
  roadtrip_day_tracks: 'day_id',
  roadtrip_vias: 'day_id after_order_index sequence lat lng',
  reservations: 'type title reservation_time confirmation_number day_id',
  reservation_endpoints: 'reservation_id role sequence',
  reservation_day_positions: 'reservation_id day_id',
  collab_notes: 'title content',
  collab_links: 'url',
  budget_category_order: 'category',
  budget_items: 'category name total_price currency expense_date',
  budget_item_members: 'budget_item_id user_id',
  budget_item_payers: 'budget_item_id user_id',
  budget_settlements: 'from_user_id to_user_id amount currency settled_at note',
  packing_bags: 'name user_id',
  packing_items: 'name category is_private',
  todo_items: 'name category due_date',
  trip_files: 'original_name file_size',
  file_links: 'file_id reservation_id assignment_id place_id budget_item_id',
};

const relations: Record<string, SectionTable> = {
  category_id: 'categories',
  tag_id: 'tags',
  day_id: 'days',
  start_day_id: 'days',
  end_day_id: 'days',
  place_id: 'places',
  derived_from_place_id: 'places',
  linked_place_id: 'places',
  accommodation_id: 'day_accommodations',
  assignment_id: 'day_assignments',
  from_assignment_id: 'day_assignments',
  to_assignment_id: 'day_assignments',
  reservation_id: 'reservations',
  budget_item_id: 'budget_items',
  bag_id: 'packing_bags',
  file_id: 'trip_files',
  note_id: 'collab_notes',
};

// These rows make up a single parent's contents. Never add a waypoint, payer,
// attachment link or booking endpoint to a row B already has.
const child: Partial<Record<SectionTable, string>> = {
  tours: 'place_id',
  tour_waypoints: 'place_id',
  tour_packing_links: 'place_id',
  tour_obstacle_reviews: 'place_id',
  place_tags: 'place_id',
  reservation_endpoints: 'reservation_id',
  reservation_day_positions: 'reservation_id',
  budget_item_members: 'budget_item_id',
  budget_item_payers: 'budget_item_id',
  file_links: 'file_id',
};

const paymentFields = ['from_user_id', 'to_user_id', 'paid_by_user_id', 'user_id'];
export function paymentActors(table: SectionTable, row: Row) {
  return table.startsWith('budget_') ? paymentFields.filter((key) => row[key] != null) : [];
}
/** Split receipts hold a second set of participant references inside their line items. */
export function mapTicket(value: Row[string], remap: (id: number) => number) {
  if (typeof value !== 'string' || !value) return value;
  let ticket: { items?: Array<{ parts?: number[] }> } | null;
  try {
    ticket = JSON.parse(value);
  } catch {
    throw new DomainError(400, 'Invalid receipt');
  }
  if (!Array.isArray(ticket?.items)) return value;
  for (const line of ticket.items) {
    if (!Array.isArray(line?.parts)) continue;
    line.parts = line.parts.map((id) => {
      if (!Number.isSafeInteger(id)) throw new DomainError(400, 'Invalid receipt participant');
      return remap(id);
    });
  }
  return JSON.stringify(ticket);
}

// Assignment references inside booking metadata need the same two passes as SQL foreign keys.
export function mapTransit(value: Row[string], remap: (id: number) => number | undefined) {
  if (typeof value !== 'string' || !value) return value;
  let metadata: {
    manual_transit?: { version?: number; from_assignment_id?: number; to_assignment_id?: number; ambiguous?: boolean };
  } | null;
  try {
    metadata = JSON.parse(value);
  } catch {
    return value;
  }
  const leg = metadata?.manual_transit;
  if (leg?.version !== 1) return value;
  let changed = false;
  for (const field of ['from_assignment_id', 'to_assignment_id'] as const) {
    const old = leg[field];
    if (old == null) continue;
    const mapped = Number.isSafeInteger(old) ? remap(old) : undefined;
    if (mapped == null) {
      // Do not attach an orphaned leg to a different stop at the same coordinates.
      delete leg[field];
      leg.ambiguous = true;
    } else leg[field] = mapped;
    changed = true;
  }
  return changed ? JSON.stringify(metadata) : value;
}

function signature(table: SectionTable, row: Row) {
  return JSON.stringify(
    match[table].split(' ').map((key) => {
      const v = row[key];
      return typeof v === 'string' ? v.trim().normalize('NFC').toLowerCase() : v;
    }),
  );
}
function byPlace(tours: Row[] = []) {
  return new Map(tours.map((r) => [Number(r.place_id), r.tour_type]));
}
function byId(rows: Row[]) {
  return new Map(rows.map((r) => [Number(r.id), r]));
}
function nextDate(start: string | null, day: number) {
  if (!start) return null;
  const d = new Date(start + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + day - 1);
  return d.toISOString().slice(0, 10);
}

interface Entry {
  table: SectionTable;
  data: Row;
  refs: string[];
  temp?: number;
  sourceId: number;
}

export interface Plan {
  inserts: Entry[];
  guests: { name: string; temp: number }[];
  links: Map<string, number>;
  files: Set<number>;
  places: Map<number, number>;
  skips: number;
  removes: number;
}

/** Plan entirely in memory. Negative keys exist only within this plan and are
 * resolved with INSERT RETURNING, never with ids supplied by the client. */
export function planTransfer(
  source: Archive,
  target: Target,
  mode: TripTransferMode,
  files?: { incoming: Map<number, string>; existing: Map<number, string> },
): Plan {
  const plan: Plan = {
    inserts: [],
    guests: [],
    links: new Map(),
    places: new Map(),
    files: new Set(),
    skips: 0,
    removes: 0,
  };
  const known = new Map(target.links.map((link) => [link.source_key, link.target_id]));
  const mapped = new Map<string, number>();
  let next = -1;
  const namespace = sourceNamespace(source);
  const recipient = target.member ?? target.owner;
  // Keep old owner keys and shared itinerary links, including those used by later photo-only imports.
  const privateBags = new Set(
    source.rows.packing_bags?.filter((row) => row.user_id != null).map((row) => Number(row.id)),
  );
  const privateItems = new Set(source.rows.packing_items?.filter((row) => row.is_private).map((row) => Number(row.id)));
  const key = (kind: string, id: number) => {
    const personal =
      kind === 'categories' ||
      kind === 'tags' ||
      (kind === 'packing_bags' && privateBags.has(id)) ||
      (kind === 'packing_items' && privateItems.has(id));
    const prefix = personal && target.member !== undefined ? namespace + '/member-' + recipient : namespace;
    return [prefix, kind, id].join('/');
  };
  function associate(k: string, id: number) {
    mapped.set(k, id);
    if (known.get(k) !== id) plan.links.set(k, id);
  }
  function actor(sourceId: number) {
    const k = key('payer', sourceId);
    const previous = mapped.get(k) ?? known.get(k);
    if (previous && (previous < 0 || target.members.includes(previous))) return previous;
    if (!source.origin && target.members.includes(sourceId)) return sourceId;
    const name = source.people.find((p) => p.id === sourceId)?.name;
    if (!name) throw new DomainError(409, 'A payment participant is unavailable');
    const temp = next--;
    plan.guests.push({ name, temp });
    associate(k, temp);
    return temp;
  }
  const sourceTours = byPlace(source.rows.tours);
  const targetTours = byPlace(target.rows.tours);
  for (const table of TRANSFER_TABLES) {
    const rows = source.rows[table];
    if (!rows) {
      if (!target.rows[table]?.length) continue;
      const available = byId(target.rows[table] ?? []);
      const prefix = [namespace, table, ''].join('/');
      for (const [k, id] of known) if (k.startsWith(prefix) && available.has(id)) mapped.set(k, id);
      continue;
    }
    const keep = mode === 'append' || table === 'categories' || table === 'tags' || table === 'packing_bags';
    const current = target.rows[table] ?? [];
    if (!keep) plan.removes += current.length;
    const existing = keep ? current : [];
    const ids = byId(existing);
    const matches = new Map<string, Row[]>();
    const last = new Map<number, number>();
    for (const row of existing) {
      const k = signature(table, row) + (table === 'places' ? (targetTours.get(Number(row.id)) ?? '') : '');
      const list = matches.get(k) ?? [];
      list.push(row);
      matches.set(k, list);
      if (table === 'day_assignments')
        last.set(Number(row.day_id), Math.max(last.get(Number(row.day_id)) ?? -1, Number(row.order_index)));
    }
    const used = new Set<number>();
    // Reserve known matches before falling back to field comparisons, even if
    // the recipient renamed or reordered an item after the previous import.
    for (const row of rows) {
      const prior = known.get(key(table, Number(row.id)));
      if (prior && ids.has(prior)) used.add(prior);
    }
    const ordered =
      table === 'day_assignments' ? [...rows].sort((a, b) => Number(a.order_index) - Number(b.order_index)) : rows;
    for (const original of ordered) {
      const { id, ...data } = original;
      const sourceId = Number(id);
      const k = key(table, sourceId);
      const refs = Object.keys(data).filter((field) => relations[field]);
      for (const field of refs) {
        const value = data[field];
        if (value != null) data[field] = mapped.get(key(relations[field], Number(value))) ?? null;
      }
      const parent = child[table];
      if (
        (parent && !(Number(data[parent]) < 0)) ||
        (table === 'place_tags' && !data.tag_id) ||
        (table === 'file_links' && refs.every((f) => f === 'file_id' || !data[f])) ||
        (table === 'roadtrip_day_tracks' && !data.place_id) ||
        (table === 'roadtrip_day_boundaries' && !data.from_assignment_id)
      ) {
        plan.skips++;
        continue;
      }
      const prior = known.get(k);
      if (prior && ids.has(prior)) {
        associate(k, prior);
        plan.skips++;
        continue;
      }
      const actors = paymentActors(table, data);
      if (table === 'budget_settlements') for (const field of actors) data[field] = actor(Number(data[field]));
      if (table === 'packing_bags' && data.user_id != null) data.user_id = recipient;
      const options = matches.get(
        signature(table, data) + (table === 'places' ? (sourceTours.get(sourceId) ?? '') : ''),
      );
      const found = options?.find((r) => {
        if (r.id != null && used.has(Number(r.id))) return false;
        return (
          table !== 'trip_files' ||
          (files?.incoming.has(sourceId) && files.incoming.get(sourceId) === files.existing.get(Number(r.id)))
        );
      });
      if (found) {
        if (id != null) {
          used.add(Number(found.id));
          associate(k, Number(found.id));
        }
        plan.skips++;
        continue;
      }
      if (table !== 'budget_settlements') for (const field of actors) data[field] = actor(Number(data[field]));
      if (TRIP_ROWS.has(table)) data.trip_id = target.header.id;
      if (table === 'categories' || table === 'tags' || table === 'collab_notes' || table === 'collab_links')
        data.user_id = recipient;
      if (table === 'packing_items' && data.is_private) data.owner_id = recipient;
      if (table === 'reservations' && data.metadata != null)
        data.metadata = mapTransit(data.metadata, (source) =>
          source > 0 ? mapped.get(key('day_assignments', source)) : undefined,
        );
      if (table === 'budget_items') data.ticket_json = mapTicket(data.ticket_json, actor);
      if (table === 'trip_files') {
        data.uploaded_by = recipient;
        plan.files.add(sourceId);
      }
      if ((mode === 'append' || target.keepSettings) && table === 'days')
        data.date = nextDate(target.header.start_date, Number(data.day_number));
      if (mode === 'append' && table === 'day_assignments' && Number(data.day_id) > 0) {
        const day = Number(data.day_id);
        data.order_index = (last.get(day) ?? -1) + 1;
        last.set(day, data.order_index);
      }
      const entry: Entry = { table, data, refs: [...refs, ...actors], sourceId };
      if (id != null) {
        entry.temp = next--;
        associate(k, entry.temp);
      }
      plan.inserts.push(entry);
    }
  }
  if (source.pictures) {
    for (const { id } of source.pictures) {
      const destination = mapped.get(key('places', id));
      if (destination) plan.places.set(id, destination);
    }
  }
  return plan;
}
