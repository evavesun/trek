import type { DB } from '../../kysely/db';

import type { Insertable } from 'kysely';

/** Dependency order for rebuilding a trip. Never accept table names from an upload. */
export const TRANSFER_TABLES = [
  'categories',
  'tags',
  'days',
  'places',
  'place_tags',
  'tours',
  'tour_waypoints',
  'tour_obstacle_reviews',
  'tour_packing_links',
  'day_accommodations',
  'day_assignments',
  'day_notes',
  'roadtrip_preferences',
  'roadtrip_day_boundaries',
  'roadtrip_day_tracks',
  'roadtrip_vias',
  'reservations',
  'reservation_endpoints',
  'reservation_day_positions',
  'collab_notes',
  'collab_links',
  'budget_category_order',
  'budget_items',
  'budget_item_members',
  'budget_item_payers',
  'budget_settlements',
  'packing_bags',
  'packing_items',
  'todo_items',
  'trip_files',
  'file_links',
] as const satisfies ReadonlyArray<keyof DB>;
export type SectionTable = (typeof TRANSFER_TABLES)[number];
export type TransferRow = Record<string, string | number | null>;
export type TransferRows = Partial<Record<SectionTable, TransferRow[]>>;
/** Pair each destination with the insert columns of that table. */
export type TransferInsert = {
  [K in SectionTable]: { table: K; row: Insertable<DB[K]> };
}[SectionTable];

/** The server's own export projection has been authenticated and all foreign keys resolved.
 * The destination database must allocate any new primary key. */
export function transferInsert(table: SectionTable, row: TransferRow): TransferInsert {
  if (!Object.keys(row).length || 'id' in row) throw new Error('Invalid trip insert');
  return { table, row } as TransferInsert;
}

export interface Header {
  id: number;
  title: string;
  description: string | null;
  start_date: string | null;
  end_date: string | null;
  currency: string | null;
  reminder_days: number | null;
}
export const TRIP_ROWS = new Set<SectionTable>([
  'days',
  'places',
  'day_accommodations',
  'day_notes',
  'roadtrip_preferences',
  'roadtrip_day_boundaries',
  'reservations',
  'collab_notes',
  'collab_links',
  'budget_category_order',
  'budget_items',
  'budget_settlements',
  'packing_bags',
  'packing_items',
  'todo_items',
  'trip_files',
]);
