import type { TripImportLinks } from '../entities/TripImportLinks.entity';
import type { DB } from '../kysely/db';
import { TrekRepository } from './_shared/trek-repository';
import type { Header, SectionTable, TransferInsert, TransferRows } from './_shared/trip-transfer';
import type { TripSection } from '@trek/shared';

type TransferDb = Pick<
  DB,
  | SectionTable
  | 'trips'
  | 'trip_import_links'
  | 'users'
  | 'trip_members'
  | 'journeys'
  | 'journey_trips'
  | 'trip_journal_links'
  | 'journey_contributors'
  | 'journey_share_tokens'
  | 'journey_photos'
  | 'trek_photos'
  | 'trip_photos'
  | 'photos'
>;

export class TripImportLinksRepository extends TrekRepository<TripImportLinks> {
  private db() {
    return this.kysely<TransferDb>();
  }

  async header(tripId: number, owner: number) {
    return this.db()
      .selectFrom('trips')
      .select(['id', 'title', 'description', 'start_date', 'end_date', 'currency', 'reminder_days'])
      .where('id', '=', tripId)
      .where('user_id', '=', owner)
      .executeTakeFirst();
  }

  /** Read only the chosen trip's artwork. The original host paths never enter an archive. */
  async cover(id: number) {
    const row = await this.db()
      .selectFrom('trips')
      .select('cover_image')
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    return row.cover_image;
  }

  async ownsLegacyPhoto(id: number, name: string) {
    return Boolean(
      await this.db()
        .selectFrom('photos')
        .select('id')
        .where('trip_id', '=', id)
        .where('filename', '=', name)
        .executeTakeFirst(),
    );
  }

  async artwork(id: number) {
    const cover_image = await this.cover(id);
    const places = await this.db()
      .selectFrom('places')
      .select(['id', 'image_url'])
      .where('trip_id', '=', id)
      .where('image_url', 'is not', null)
      .orderBy('id')
      .execute();
    return [{ id: 0, image_url: cover_image }, ...places];
  }

  /** A journal may span trips. Never collect an entire multi-trip journal, a guest's
   * library, or a different account's provider credentials. */
  async photoSources(id: number, owner: number) {
    const db = this.db();
    const linked = db.selectFrom('journey_trips').select('journey_id').where('trip_id', '=', id);
    const journals = db.selectFrom('trip_journal_links').select('journey_id').where('trip_id', '=', id);
    const journeys = db
      .selectFrom('journeys')
      .select('id')
      .where('user_id', '=', owner)
      .where((eb) => eb.or([eb('id', 'in', linked), eb('id', 'in', journals)]))
      .where('id', 'not in', db.selectFrom('journey_trips').select('journey_id').where('trip_id', '!=', id))
      .where('id', 'not in', db.selectFrom('trip_journal_links').select('journey_id').where('trip_id', '!=', id));
    const gallery = await db
      .selectFrom('journey_photos as g')
      .innerJoin('trek_photos as p', 'p.id', 'g.photo_id')
      .select(['p.id', 'p.file_path', 'p.provider', 'p.taken_at', 'g.caption'])
      .where('g.journey_id', 'in', journeys)
      .where('p.media_type', '=', 'image')
      .where((eb) =>
        eb.or([eb('p.owner_id', '=', owner), eb.and([eb('p.provider', '=', 'local'), eb('p.owner_id', 'is', null)])]),
      )
      .where((eb) => eb.or([eb('g.owner_id', '=', owner), eb('g.owner_id', 'is', null)]))
      .orderBy('g.journey_id')
      .orderBy('g.sort_order')
      .orderBy('g.id')
      .execute();
    const photos = await db
      .selectFrom('trip_photos as t')
      .innerJoin('trek_photos as p', 'p.id', 't.photo_id')
      .select(['p.id', 'p.file_path', 'p.provider', 'p.taken_at'])
      .where('t.trip_id', '=', id)
      .where('t.user_id', '=', owner)
      .where('p.media_type', '=', 'image')
      .where((eb) =>
        eb.or([eb('p.owner_id', '=', owner), eb.and([eb('p.provider', '=', 'local'), eb('p.owner_id', 'is', null)])]),
      )
      .orderBy('t.id')
      .execute();
    const legacy = await db
      .selectFrom('photos')
      .select(['id', 'filename', 'caption', 'taken_at'])
      .where('trip_id', '=', id)
      .orderBy('id')
      .execute();
    // Preserve gallery order and captions when a photo is in both views.
    const seen = new Set(gallery.map((p) => p.id));
    const all = [...gallery, ...photos.filter((p) => !seen.has(p.id)).map((p) => ({ ...p, caption: null }))];
    return { photos: [...new Map(all.map((p) => [p.id, p])).values()], legacy };
  }

  /** Only reuse the private destination we created while it is still private and belongs to this trip. */
  async privateAlbum(trip: number, owner: number, journey: number) {
    const db = this.db();
    const current = await db
      .selectFrom('journeys as j')
      .innerJoin('journey_trips as t', 'j.id', 't.journey_id')
      .select(['j.id', 'j.updated_at'])
      .where('t.trip_id', '=', trip)
      .where('j.id', '=', journey)
      .where('j.user_id', '=', owner)
      .where('j.id', 'not in', db.selectFrom('journey_trips').select('journey_id').where('trip_id', '!=', trip))
      .where('j.id', 'not in', db.selectFrom('journey_contributors').select('journey_id').where('user_id', '!=', owner))
      .where('j.id', 'not in', db.selectFrom('journey_share_tokens').select('journey_id'))
      .where('j.id', 'not in', db.selectFrom('trip_journal_links').select('journey_id'))
      .executeTakeFirst();
    if (!current) return;
    const photos = await db
      .selectFrom('journey_photos')
      .select(['id', 'sort_order', 'photo_id'])
      .where('journey_id', '=', journey)
      .orderBy('id')
      .execute();
    return { ...current, photos };
  }

  async newAlbum(trip: number, owner: number, title: string) {
    const db = this.db(),
      now = Date.now();
    const { id } = await db
      .insertInto('journeys')
      .values({ user_id: owner, title, status: 'active', created_at: now, updated_at: now })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db
      .insertInto('journey_contributors')
      .values({ journey_id: id, user_id: owner, role: 'owner', added_at: now })
      .execute();
    await db.insertInto('journey_trips').values({ journey_id: id, trip_id: trip, added_at: now }).execute();
    return id;
  }

  async albumPhoto(journey: number, name: string, caption: string | null, takenAt: string | null, position: number) {
    const db = this.db();
    const { id } = await db
      .insertInto('trek_photos')
      .values({ provider: 'local', media_type: 'image', file_path: 'journey/' + name, taken_at: takenAt })
      .returning('id')
      .executeTakeFirstOrThrow();
    const row = await db
      .insertInto('journey_photos')
      .values({ journey_id: journey, photo_id: id, caption, shared: 0, sort_order: position, created_at: Date.now() })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  }

  async setArtwork(trip: number, place: number, url: string) {
    if (place === 0) {
      await this.db()
        .updateTable('trips')
        .set({ cover_image: url, updated_at: new Date().toISOString() })
        .where('id', '=', trip)
        .execute();
    } else {
      await this.db()
        .updateTable('places')
        .set({ image_url: url, updated_at: new Date().toISOString() })
        .where('trip_id', '=', trip)
        .where('id', '=', place)
        .execute();
    }
  }

  async links(tripId: number) {
    return this.db()
      .selectFrom('trip_import_links')
      .select(['source_key', 'target_id'])
      .where('trip_id', '=', tripId)
      .orderBy('source_key')
      .execute();
  }

  async people(tripId: number, owner: number) {
    const db = this.db();
    const members = db.selectFrom('trip_members').select('user_id').where('trip_id', '=', tripId);
    return db
      .selectFrom('users')
      .select(['id', 'display_name', 'username'])
      .where((eb) => eb.or([eb('id', '=', owner), eb('id', 'in', members)]))
      .orderBy('id')
      .execute();
  }

  /** Keep the export allowlist explicit. No feed tokens, external sync credentials, deleted files or other people's private packing. */
  async readRows(tripId: number, owner: number, selected: ReadonlySet<TripSection>, target: boolean) {
    const db = this.db();
    const days = db.selectFrom('days').select('id').where('trip_id', '=', tripId);
    const places = db.selectFrom('places').select('id').where('trip_id', '=', tripId);
    const bookings = db.selectFrom('reservations').select('id').where('trip_id', '=', tripId);
    const costs = db.selectFrom('budget_items').select('id').where('trip_id', '=', tripId);
    const files = db
      .selectFrom('trip_files')
      .select('id')
      .where('trip_id', '=', tripId)
      .where('deleted_at', 'is', null)
      .where('message_id', 'is', null);
    const rows: TransferRows = {};
    if (selected.has('plan')) {
      rows.categories = await db
        .selectFrom('categories')
        .select(['id', 'name', 'color', 'icon'])
        .where((eb) => eb.or([eb('user_id', 'is', null), eb('user_id', '=', owner)]))
        .orderBy('id')
        .execute();
      rows.tags = await db
        .selectFrom('tags')
        .select(['id', 'name', 'color'])
        .where('user_id', '=', owner)
        .orderBy('id')
        .execute();
      rows.days = await db
        .selectFrom('days')
        .select(['id', 'day_number', 'date', 'notes', 'title', 'default_transport_mode'])
        .where('trip_id', '=', tripId)
        .orderBy('id')
        .execute();
      rows.places = await db
        .selectFrom('places')
        .select([
          'id',
          'name',
          'description',
          'lat',
          'lng',
          'address',
          'category_id',
          'price',
          'currency',
          'reservation_status',
          'reservation_notes',
          'reservation_datetime',
          'place_time',
          'end_time',
          'duration_minutes',
          'notes',
          'image_url',
          'google_place_id',
          'google_ftid',
          'website',
          'phone',
          'transport_mode',
          'osm_id',
          'route_geometry',
          'route_color',
          'stop_type',
          'fill_percent',
          'amap_poi_id',
          'source',
          'email',
          'opening_hours',
        ])
        .where('trip_id', '=', tripId)
        .orderBy('id')
        .execute();
      rows.place_tags = await db
        .selectFrom('place_tags')
        .select(['place_id', 'tag_id'])
        .where('place_id', 'in', places)
        .where('tag_id', 'in', db.selectFrom('tags').select('id').where('user_id', '=', owner))
        .orderBy('place_id')
        .execute();
      rows.tours = await db
        .selectFrom('tours')
        .select([
          'place_id',
          'tour_type',
          'distance',
          'elevation_gain',
          'elevation_loss',
          'duration',
          'difficulty',
          'max_hiking_difficulty',
          'planned_duration_minutes',
          'break_additional_minutes',
          'derived_from_place_id',
          'recorded_route_geometry',
          'origin',
          'origin_file_name',
          'boat_type',
          'water_context',
          'paddle_speed_kmh',
          'portage_speed_kmh',
          'track_marks',
          'paddle_lake_style',
          'hiking_preferences',
          'taken_over_from_trip_title',
          'taken_over_from_tour_name',
          'bike_profile',
          'run_profile',
          'run_pace_seconds_per_km',
          'ski_technique',
          'track_started_at',
          'track_ended_at',
          'ski_discipline',
          'ski_options',
        ])
        .where('place_id', 'in', places)
        .orderBy('place_id')
        .execute();
      rows.tour_waypoints = await db
        .selectFrom('tour_waypoints')
        .select([
          'id',
          'place_id',
          'lat',
          'lng',
          'role',
          'sequence',
          'fixed_leg',
          'lock',
          'shaping',
          'linked_place_id',
          'station_key',
          'name',
          'stay_minutes',
          'importance',
          'protected',
          'opening_hours',
          'poi_category',
          'stage_end',
        ])
        .where('place_id', 'in', places)
        .orderBy('id')
        .execute();
      rows.tour_obstacle_reviews = await db
        .selectFrom('tour_obstacle_reviews')
        .select([
          'place_id',
          'obstacle_key',
          'decision',
          'note',
          'route_fingerprint',
          'source_fingerprint',
          'obstacle_snapshot',
          'decided_at',
        ])
        .where('place_id', 'in', places)
        .orderBy('place_id')
        .execute();
      rows.tour_packing_links = await db
        .selectFrom('tour_packing_links')
        .select(['place_id', 'category'])
        .where('place_id', 'in', places)
        .orderBy('place_id')
        .execute();
      rows.day_accommodations = await db
        .selectFrom('day_accommodations')
        .select([
          'id',
          'place_id',
          'start_day_id',
          'end_day_id',
          'check_in',
          'check_in_end',
          'check_out',
          'confirmation',
          'notes',
        ])
        .where('trip_id', '=', tripId)
        .orderBy('id')
        .execute();
      rows.day_assignments = await db
        .selectFrom('day_assignments')
        .select([
          'id',
          'day_id',
          'place_id',
          'order_index',
          'notes',
          'reservation_status',
          'reservation_notes',
          'reservation_datetime',
          'assignment_time',
          'assignment_end_time',
          'leg_transport_mode',
          'incoming_leg_transport_mode',
          'end_day',
          'accommodation_id',
          'route_excluded',
          'tour_stage_key',
        ])
        .where('day_id', 'in', days)
        .where('place_id', 'in', places)
        .orderBy('id')
        .execute();
      rows.day_notes = await db
        .selectFrom('day_notes')
        .select(['id', 'day_id', 'text', 'time', 'icon', 'sort_order', 'color'])
        .where('trip_id', '=', tripId)
        .orderBy('id')
        .execute();
      rows.roadtrip_preferences = await db
        .selectFrom('roadtrip_preferences')
        .select(['key', 'value'])
        .where('trip_id', '=', tripId)
        .orderBy('key')
        .execute();
      rows.roadtrip_day_boundaries = await db
        .selectFrom('roadtrip_day_boundaries')
        .select(['day_number', 'from_assignment_id', 'to_assignment_id', 'fraction'])
        .where('trip_id', '=', tripId)
        .orderBy('day_number')
        .execute();
      rows.roadtrip_day_tracks = await db
        .selectFrom('roadtrip_day_tracks')
        .select(['day_id', 'place_id', 'stray_km'])
        .where('day_id', 'in', days)
        .orderBy('day_id')
        .execute();
      rows.roadtrip_vias = await db
        .selectFrom('roadtrip_vias')
        .select(['id', 'day_id', 'after_order_index', 'sequence', 'lat', 'lng'])
        .where('day_id', 'in', days)
        .orderBy('id')
        .execute();
      rows.reservations = await db
        .selectFrom('reservations')
        .select([
          'id',
          'day_id',
          'end_day_id',
          'place_id',
          'assignment_id',
          'title',
          'accommodation_id',
          'reservation_time',
          'reservation_end_time',
          'location',
          'confirmation_number',
          'notes',
          'status',
          'type',
          'metadata',
          'day_plan_position',
          'needs_review',
          'url',
          'ingest_state',
        ])
        .where('trip_id', '=', tripId)
        .orderBy('id')
        .execute();
      rows.reservation_endpoints = await db
        .selectFrom('reservation_endpoints')
        .select([
          'id',
          'reservation_id',
          'role',
          'sequence',
          'name',
          'code',
          'lat',
          'lng',
          'timezone',
          'local_time',
          'local_date',
        ])
        .where('reservation_id', 'in', bookings)
        .orderBy('id')
        .execute();
      rows.reservation_day_positions = await db
        .selectFrom('reservation_day_positions')
        .select(['reservation_id', 'day_id', 'position'])
        .where('reservation_id', 'in', bookings)
        .orderBy('reservation_id')
        .execute();
      if (!target) {
        const used = new Set(rows.places.map((p) => p.category_id));
        const tagged = new Set(rows.place_tags.map((p) => p.tag_id));
        rows.categories = rows.categories.filter((c) => used.has(c.id));
        rows.tags = rows.tags.filter((t) => tagged.has(t.id));
        for (const place of rows.places) {
          place.image_url = null; // New archives carry pictures only in the dedicated section.
        }
      }
    }
    if (selected.has('notes')) {
      rows.collab_notes = await db
        .selectFrom('collab_notes')
        .select(['id', 'category', 'title', 'content', 'color', 'pinned', 'website'])
        .where('trip_id', '=', tripId)
        .orderBy('id')
        .execute();
      rows.collab_links = await db
        .selectFrom('collab_links')
        .select(['id', 'title', 'url', 'pinned'])
        .where('trip_id', '=', tripId)
        .orderBy('id')
        .execute();
    }
    if (selected.has('money')) {
      rows.budget_category_order = await db
        .selectFrom('budget_category_order')
        .select(['category', 'sort_order'])
        .where('trip_id', '=', tripId)
        .orderBy('category')
        .execute();
      rows.budget_items = await db
        .selectFrom('budget_items')
        .select([
          'id',
          'category',
          'name',
          'total_price',
          'persons',
          'days',
          'note',
          'sort_order',
          'paid_by_user_id',
          'expense_date',
          'reservation_id',
          'currency',
          'exchange_rate',
          'ticket_json',
          'place_id',
        ])
        .where('trip_id', '=', tripId)
        .orderBy('id')
        .execute();
      rows.budget_item_members = await db
        .selectFrom('budget_item_members')
        .select(['id', 'budget_item_id', 'user_id', 'paid', 'amount'])
        .where('budget_item_id', 'in', costs)
        .orderBy('id')
        .execute();
      rows.budget_item_payers = await db
        .selectFrom('budget_item_payers')
        .select(['id', 'budget_item_id', 'user_id', 'amount'])
        .where('budget_item_id', 'in', costs)
        .orderBy('id')
        .execute();
      rows.budget_settlements = await db
        .selectFrom('budget_settlements')
        .select(['id', 'from_user_id', 'to_user_id', 'amount', 'currency', 'exchange_rate', 'settled_at', 'note'])
        .where('trip_id', '=', tripId)
        .orderBy('id')
        .execute();
    }
    if (selected.has('packing') || selected.has('private')) {
      rows.packing_bags = await db
        .selectFrom('packing_bags')
        .select(['id', 'name', 'color', 'weight_limit_grams', 'sort_order', 'user_id'])
        .where('trip_id', '=', tripId)
        .where((eb) => eb.or([eb('user_id', 'is', null), eb('user_id', '=', owner)]))
        .orderBy('id')
        .execute();
      rows.packing_items = await db
        .selectFrom('packing_items')
        .select([
          'id',
          'name',
          'checked',
          'category',
          'sort_order',
          'weight_grams',
          'bag_id',
          'quantity',
          'is_private',
          'packed_quantity',
        ])
        .where('trip_id', '=', tripId)
        .where((eb) => eb.or([eb('is_private', '=', 0), eb('owner_id', '=', owner)]))
        .orderBy('id')
        .execute();
      rows.packing_items = rows.packing_items.filter((p) => selected.has(p.is_private ? 'private' : 'packing'));
      const used = new Set(rows.packing_items.map((p) => p.bag_id));
      rows.packing_bags = rows.packing_bags.filter((b) =>
        b.user_id == null ? selected.has('packing') || used.has(b.id) : selected.has('private'),
      );
    }
    if (selected.has('todos')) {
      rows.todo_items = await db
        .selectFrom('todo_items')
        .select(['id', 'name', 'checked', 'category', 'sort_order', 'due_date', 'description', 'priority'])
        .where('trip_id', '=', tripId)
        .orderBy('id')
        .execute();
    }
    if (selected.has('files')) {
      rows.trip_files = await db
        .selectFrom('trip_files')
        .select([
          'id',
          'place_id',
          'reservation_id',
          'filename',
          'original_name',
          'file_size',
          'mime_type',
          'description',
          'note_id',
          'starred',
        ])
        .where('trip_id', '=', tripId)
        .where('deleted_at', 'is', null)
        .where('message_id', 'is', null)
        .orderBy('id')
        .execute();
      rows.file_links = await db
        .selectFrom('file_links')
        .select(['id', 'file_id', 'reservation_id', 'assignment_id', 'place_id', 'budget_item_id'])
        .where('file_id', 'in', files)
        .orderBy('id')
        .execute();
    }
    // A later export may contain just attachments or payments. Resolve earlier
    // imports only against ids that still belong to this destination trip.
    if (
      target &&
      !selected.has('plan') &&
      (selected.has('files') || selected.has('money') || selected.has('pictures'))
    ) {
      rows.places = await places.select('image_url').orderBy('id').execute();
      rows.reservations = await bookings.orderBy('id').execute();
      rows.day_assignments = await db
        .selectFrom('day_assignments')
        .select('id')
        .where('day_id', 'in', days)
        .orderBy('id')
        .execute();
    }
    if (target && selected.has('files')) {
      if (!selected.has('money')) rows.budget_items = await costs.orderBy('id').execute();
      if (!selected.has('notes'))
        rows.collab_notes = await db
          .selectFrom('collab_notes')
          .select('id')
          .where('trip_id', '=', tripId)
          .orderBy('id')
          .execute();
    }
    return rows;
  }

  /** A replacement keeps the trip identity, permissions, feeds, archive and uploads owned by other domains. */
  async clearSelected(
    tripId: number,
    actor: number,
    selected: ReadonlySet<TripSection>,
    header: Header,
    now: string,
    settingsOwner: number | null,
  ) {
    const db = this.db();
    if (selected.has('files')) {
      await db
        .updateTable('trip_files')
        .set({ deleted_at: now })
        .where('trip_id', '=', tripId)
        .where('deleted_at', 'is', null)
        .where('message_id', 'is', null)
        .execute();
    }
    if (selected.has('money')) {
      await db.deleteFrom('budget_settlements').where('trip_id', '=', tripId).execute();
      await db.deleteFrom('budget_items').where('trip_id', '=', tripId).execute();
      await db.deleteFrom('budget_category_order').where('trip_id', '=', tripId).execute();
    }
    if (selected.has('notes')) {
      await db.deleteFrom('collab_notes').where('trip_id', '=', tripId).execute();
      await db.deleteFrom('collab_links').where('trip_id', '=', tripId).execute();
    }
    if (selected.has('todos')) await db.deleteFrom('todo_items').where('trip_id', '=', tripId).execute();
    if (selected.has('private'))
      await db
        .deleteFrom('packing_items')
        .where('trip_id', '=', tripId)
        .where('is_private', '=', 1)
        .where('owner_id', '=', actor)
        .execute();
    if (selected.has('packing')) {
      await db.deleteFrom('packing_items').where('trip_id', '=', tripId).where('is_private', '=', 0).execute();
      // Retain the bags themselves. An unselected private list may share a bag.
    }
    if (selected.has('plan')) {
      await db.deleteFrom('roadtrip_preferences').where('trip_id', '=', tripId).execute();
      await db.deleteFrom('roadtrip_day_boundaries').where('trip_id', '=', tripId).execute();
      await db.deleteFrom('reservations').where('trip_id', '=', tripId).execute();
      await db.deleteFrom('day_accommodations').where('trip_id', '=', tripId).execute();
      await db.deleteFrom('days').where('trip_id', '=', tripId).execute();
      await db.deleteFrom('places').where('trip_id', '=', tripId).execute();
      if (settingsOwner === null) return;
      await db
        .updateTable('trips')
        .set({
          title: header.title,
          description: header.description,
          start_date: header.start_date,
          end_date: header.end_date,
          currency: header.currency,
          reminder_days: header.reminder_days,
          reminder_sent_for: null,
          updated_at: now,
        })
        .where('id', '=', tripId)
        .where('user_id', '=', settingsOwner)
        .execute();
    }
  }

  async remember(tripId: number, source_key: string, target_id: number) {
    await this.db()
      .insertInto('trip_import_links')
      .values({ trip_id: tripId, source_key, target_id })
      .onConflict((oc) => oc.columns(['trip_id', 'source_key']).doUpdateSet({ target_id }))
      .execute();
  }

  /** Values come from the checked export projection with locally remapped foreign keys. */
  async add({ table, row }: TransferInsert, hasId: boolean): Promise<number | undefined> {
    const query = this.db().insertInto(table).values(row);
    if (hasId) {
      const result = await query.returning((eb) => eb.ref('id').as('id')).executeTakeFirstOrThrow();
      return Number(result.id);
    }
    await query.execute();
    return undefined;
  }
}
