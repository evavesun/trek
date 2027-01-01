import { TRANSFER_TABLES, type SectionTable, type TransferRows } from '../../db/repositories/_shared/trip-transfer';
import type { Archive } from './trip-archive';
import { TRIP_SECTIONS, type TripSection } from '@trek/shared';

import { z } from 'zod';

const id = z.int().positive();
const text = z.string().max(1024 * 1024);
const flag = z.union([z.literal(0), z.literal(1)]);
const url = z
  .string()
  .max(8192)
  .regex(/^https?:\/\/[^\s]+$/i);
const website = z
  .string()
  .max(8192)
  .refine((value) => !/^[^/?#]*:/.test(value) || /^https?:\/\//i.test(value));
const day = z.int().min(1).max(100000);
const num = z.number().finite();
const date = z.iso.date().nullable();
const photoData = z
  .string()
  .min(4)
  .max(28 * 1024 * 1024);
const artworkId = z.int().nonnegative();
export const externalPicture = z
  .url({ protocol: /^https?$/ })
  .max(2048)
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const parsed = new URL(value);
    return !parsed.username && !parsed.password && /^https?:\/\/[^\s"'<>]+$/i.test(value);
  });
const envelope = z.strictObject({
  pictures: z
    .array(
      z.union([
        z.strictObject({ id: artworkId, url: externalPicture }),
        z.strictObject({ id: artworkId, data: photoData, credit: z.string().max(4096).nullable().optional() }),
      ]),
    )
    .max(50000)
    .optional(),
  album: z
    .array(
      z.strictObject({
        id,
        legacy: z.boolean(),
        data: photoData,
        caption: text.nullable(),
        takenAt: z.string().max(128).nullable(),
      }),
    )
    .max(50000)
    .optional(),
  origin: z.string().regex(/^[0-9a-f]{64}$/),
  header: z.strictObject({
    id,
    title: z.string().min(1).max(1024),
    description: text.nullable(),
    start_date: date,
    end_date: date,
    currency: z.string().max(32).nullable(),
    reminder_days: z.int().nullable(),
  }),
  sections: z.array(z.enum(TRIP_SECTIONS)).min(1).max(TRIP_SECTIONS.length),
  people: z.array(z.strictObject({ id, name: z.string().min(1).max(50) })).max(500),
  rows: z.partialRecord(z.enum(TRANSFER_TABLES), z.array(z.unknown()).max(50000)),
  contents: z.record(z.string().regex(/^[1-9]\d{0,15}$/), z.string()),
});

// Version 2 is an external file format. Keep this allowlist independent of the live
// SQL schema. A new column on a table must never become writable through a file.
const tables = {
  categories: [
    'plan',
    z.strictObject({
      id,
      name: text,
      color: text.nullable(),
      icon: text.nullable(),
    }),
  ],
  tags: [
    'plan',
    z.strictObject({
      id,
      name: text,
      color: text.nullable(),
    }),
  ],
  days: [
    'plan',
    z.strictObject({
      id,
      day_number: day,
      date: text.nullable(),
      notes: text.nullable(),
      title: text.nullable(),
      default_transport_mode: text.nullable(),
    }),
  ],
  places: [
    'plan',
    z.strictObject({
      id,
      name: text,
      description: text.nullable(),
      lat: num.nullable(),
      lng: num.nullable(),
      address: text.nullable(),
      category_id: id.nullable(),
      price: num.nullable(),
      currency: text.nullable(),
      reservation_status: text.nullable(),
      reservation_notes: text.nullable(),
      reservation_datetime: text.nullable(),
      place_time: text.nullable(),
      end_time: text.nullable(),
      duration_minutes: num.nullable(),
      notes: text.nullable(),
      image_url: url.nullable(),
      google_place_id: text.nullable(),
      google_ftid: text.nullable(),
      website: website.nullable(),
      phone: text.nullable(),
      transport_mode: text.nullable(),
      osm_id: text.nullable(),
      route_geometry: z
        .string()
        .max(32 * 1024 * 1024)
        .nullable(),
      route_color: text.nullable(),
      stop_type: text.nullable(),
      fill_percent: num.nullable(),
      amap_poi_id: text.nullable(),
      source: text.nullable(),
      email: text.nullable(),
      opening_hours: text.nullable(),
    }),
  ],
  place_tags: [
    'plan',
    z.strictObject({
      place_id: id,
      tag_id: id,
    }),
  ],
  tours: [
    'plan',
    z.strictObject({
      place_id: id,
      tour_type: text,
      distance: num.nullable(),
      elevation_gain: num.nullable(),
      elevation_loss: num.nullable(),
      duration: num.nullable(),
      difficulty: text.nullable(),
      max_hiking_difficulty: num.nullable(),
      planned_duration_minutes: num.nullable(),
      break_additional_minutes: num.nullable(),
      derived_from_place_id: id.nullable(),
      recorded_route_geometry: z
        .string()
        .max(32 * 1024 * 1024)
        .nullable(),
      origin: text,
      origin_file_name: text.nullable(),
      boat_type: text.nullable(),
      water_context: text.nullable(),
      paddle_speed_kmh: num.nullable(),
      portage_speed_kmh: num.nullable(),
      track_marks: z
        .string()
        .max(32 * 1024 * 1024)
        .nullable(),
      paddle_lake_style: text.nullable(),
      hiking_preferences: text.nullable(),
      taken_over_from_trip_title: text.nullable(),
      taken_over_from_tour_name: text.nullable(),
      bike_profile: text.nullable(),
      run_profile: text.nullable(),
      run_pace_seconds_per_km: num.nullable(),
      ski_technique: text.nullable(),
      track_started_at: text.nullable(),
      track_ended_at: text.nullable(),
      ski_discipline: text.nullable(),
      ski_options: text.nullable(),
    }),
  ],
  tour_waypoints: [
    'plan',
    z.strictObject({
      id,
      place_id: id,
      lat: num,
      lng: num,
      role: text,
      sequence: num,
      fixed_leg: z
        .string()
        .max(32 * 1024 * 1024)
        .nullable(),
      lock: text.nullable(),
      shaping: num,
      linked_place_id: id.nullable(),
      station_key: text.nullable(),
      name: text.nullable(),
      stay_minutes: num.nullable(),
      importance: text.nullable(),
      protected: num,
      opening_hours: text.nullable(),
      poi_category: text.nullable(),
      stage_end: num,
    }),
  ],
  tour_obstacle_reviews: [
    'plan',
    z.strictObject({
      place_id: id,
      obstacle_key: text,
      decision: text,
      note: text.nullable(),
      route_fingerprint: text,
      source_fingerprint: text,
      obstacle_snapshot: text,
      decided_at: text,
    }),
  ],
  tour_packing_links: [
    'plan',
    z.strictObject({
      place_id: id,
      category: text.nullable(),
    }),
  ],
  day_accommodations: [
    'plan',
    z.strictObject({
      id,
      place_id: id.nullable(),
      start_day_id: id,
      end_day_id: id,
      check_in: text.nullable(),
      check_in_end: text.nullable(),
      check_out: text.nullable(),
      confirmation: text.nullable(),
      notes: text.nullable(),
    }),
  ],
  day_assignments: [
    'plan',
    z.strictObject({
      id,
      day_id: id,
      place_id: id,
      order_index: num.nullable(),
      notes: text.nullable(),
      reservation_status: text.nullable(),
      reservation_notes: text.nullable(),
      reservation_datetime: text.nullable(),
      assignment_time: text.nullable(),
      assignment_end_time: text.nullable(),
      leg_transport_mode: text.nullable(),
      incoming_leg_transport_mode: text.nullable(),
      end_day: num,
      accommodation_id: id.nullable(),
      route_excluded: flag,
      tour_stage_key: text.nullable(),
    }),
  ],
  day_notes: [
    'plan',
    z.strictObject({
      id,
      day_id: id,
      text,
      time: text.nullable(),
      icon: text.nullable(),
      sort_order: num.nullable(),
      color: text.nullable(),
    }),
  ],
  roadtrip_preferences: [
    'plan',
    z.strictObject({
      key: z
        .string()
        .max(255)
        .refine((k) => !Object.hasOwn(Object.prototype, k) && k !== 'prototype'),
      value: text,
    }),
  ],
  roadtrip_day_boundaries: [
    'plan',
    z.strictObject({
      day_number: day,
      from_assignment_id: id,
      to_assignment_id: id.nullable(),
      fraction: num,
    }),
  ],
  roadtrip_day_tracks: [
    'plan',
    z.strictObject({
      day_id: id,
      place_id: id,
      stray_km: num.nullable(),
    }),
  ],
  roadtrip_vias: [
    'plan',
    z.strictObject({
      id,
      day_id: id,
      after_order_index: num,
      sequence: num,
      lat: num,
      lng: num,
    }),
  ],
  reservations: [
    'plan',
    z.strictObject({
      id,
      day_id: id.nullable(),
      end_day_id: id.nullable(),
      place_id: id.nullable(),
      assignment_id: id.nullable(),
      title: text,
      accommodation_id: z
        .string()
        .regex(/^[1-9]\d{0,15}$/)
        .nullable(),
      reservation_time: text.nullable(),
      reservation_end_time: text.nullable(),
      location: text.nullable(),
      confirmation_number: text.nullable(),
      notes: text.nullable(),
      status: text.nullable(),
      type: text.nullable(),
      metadata: text.nullable(),
      day_plan_position: num.nullable(),
      needs_review: flag,
      url: website.nullable(),
      ingest_state: text,
    }),
  ],
  reservation_endpoints: [
    'plan',
    z.strictObject({
      id,
      reservation_id: id,
      role: text,
      sequence: num,
      name: text,
      code: text.nullable(),
      lat: num,
      lng: num,
      timezone: text.nullable(),
      local_time: text.nullable(),
      local_date: text.nullable(),
    }),
  ],
  reservation_day_positions: [
    'plan',
    z.strictObject({
      reservation_id: id,
      day_id: id,
      position: num,
    }),
  ],
  collab_notes: [
    'notes',
    z.strictObject({
      id,
      category: text.nullable(),
      title: text,
      content: text.nullable(),
      color: text.nullable(),
      pinned: flag.nullable(),
      website: website.nullable(),
    }),
  ],
  collab_links: [
    'notes',
    z.strictObject({
      id,
      title: text,
      url: website,
      pinned: flag.nullable(),
    }),
  ],
  budget_category_order: [
    'money',
    z.strictObject({
      category: text,
      sort_order: num,
    }),
  ],
  budget_items: [
    'money',
    z.strictObject({
      id,
      category: text,
      name: text,
      total_price: num,
      persons: num.nullable(),
      days: num.nullable(),
      note: text.nullable(),
      sort_order: num.nullable(),
      paid_by_user_id: id.nullable(),
      expense_date: text.nullable(),
      reservation_id: id.nullable(),
      currency: text.nullable(),
      exchange_rate: num,
      ticket_json: text.nullable(),
      place_id: id.nullable(),
    }),
  ],
  budget_item_members: [
    'money',
    z.strictObject({
      id,
      budget_item_id: id,
      user_id: id,
      paid: flag,
      amount: num.nullable(),
    }),
  ],
  budget_item_payers: [
    'money',
    z.strictObject({
      id,
      budget_item_id: id,
      user_id: id,
      amount: num,
    }),
  ],
  budget_settlements: [
    'money',
    z.strictObject({
      id,
      from_user_id: id,
      to_user_id: id,
      amount: num,
      currency: text.nullable(),
      exchange_rate: num,
      settled_at: text.nullable(),
      note: text.nullable(),
    }),
  ],
  packing_bags: [
    'packing',
    z.strictObject({
      id,
      name: text,
      color: text,
      weight_limit_grams: num.nullable(),
      sort_order: num.nullable(),
      user_id: id.nullable(),
    }),
  ],
  packing_items: [
    'packing',
    z.strictObject({
      id,
      name: text,
      checked: flag.nullable(),
      category: text.nullable(),
      sort_order: num.nullable(),
      weight_grams: num.nullable(),
      bag_id: id.nullable(),
      quantity: num,
      is_private: flag,
      packed_quantity: num.nullable(),
    }),
  ],
  todo_items: [
    'todos',
    z.strictObject({
      id,
      name: text,
      checked: flag.nullable(),
      category: text.nullable(),
      sort_order: num.nullable(),
      due_date: text.nullable(),
      description: text.nullable(),
      priority: num.nullable(),
    }),
  ],
  trip_files: [
    'files',
    z.strictObject({
      id,
      place_id: id.nullable(),
      reservation_id: id.nullable(),
      original_name: z
        .string()
        .min(1)
        .max(1024)
        .regex(/^[^/\\\p{Cc}]+$/u),
      file_size: z.int().nonnegative(),
      mime_type: z
        .string()
        .max(255)
        .regex(/^[\w.+-]+\/[\w.+-]+$/)
        .nullable(),
      description: text.nullable(),
      note_id: id.nullable(),
      starred: flag.nullable(),
    }),
  ],
  file_links: [
    'files',
    z.strictObject({
      id,
      file_id: id,
      reservation_id: id.nullable(),
      assignment_id: id.nullable(),
      place_id: id.nullable(),
      budget_item_id: id.nullable(),
    }),
  ],
} satisfies Record<SectionTable, [TripSection, z.ZodObject]>;

export function parsePortableTrip(value: unknown): Archive {
  const data = envelope.parse(value);
  const selected = new Set(data.sections);
  if (selected.size !== data.sections.length) throw new Error('Duplicate section');
  const rows: TransferRows = {};
  if (
    selected.has('pictures') !== (data.pictures !== undefined) ||
    selected.has('album') !== (data.album !== undefined)
  )
    throw new Error('Inconsistent photo selection');
  const pictures = data.pictures ?? [],
    album = data.album ?? [];
  if (
    new Set(pictures.map((p) => p.id)).size !== pictures.length ||
    new Set(album.map((p) => [p.legacy, p.id].join('/'))).size !== album.length
  )
    throw new Error('Duplicate photo');
  let count = pictures.length + album.length;
  if (count > 50000) throw new Error('Too many photos');
  for (const table of TRANSFER_TABLES) {
    const [section, schema] = tables[table];
    const expected = selected.has(section) || (section === 'packing' && selected.has('private'));
    const items = data.rows[table];
    // Missing tables are not empty tables: never clear an unrepresented section.
    if (expected !== (items !== undefined)) throw new Error('Inconsistent selection');
    if (!items) continue;
    count += items.length;
    if (count > 50000) throw new Error('Too many items');
    const ids = new Set<number>();
    rows[table] = items.map((item) => {
      const row = schema.parse(item);
      if ('id' in row) {
        if (ids.has(row.id)) throw new Error('Duplicate item');
        ids.add(row.id);
      }
      if ('is_private' in row && !selected.has(row.is_private ? 'private' : 'packing'))
        throw new Error('Unselected packing list');
      if ('file_size' in row && !Object.hasOwn(data.contents, row.id)) throw new Error('Missing attachment');
      return row;
    });
  }
  if (Object.keys(data.contents).length !== (rows.trip_files?.length ?? 0)) throw new Error('Unexpected attachment');
  const { id, title, description, start_date, end_date, currency, reminder_days } = data.header;
  const images = data.album?.map(({ id, legacy, data, caption, takenAt }) => ({ id, legacy, data, caption, takenAt }));
  return {
    ...data,
    album: images,
    header: { id, title, description, start_date, end_date, currency, reminder_days },
    rows,
  };
}
