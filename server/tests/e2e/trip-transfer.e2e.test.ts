import { BudgetItemPayers } from '../../src/db/entities/BudgetItemPayers.entity';
import { BudgetItems } from '../../src/db/entities/BudgetItems.entity';
import { DayAccommodations } from '../../src/db/entities/DayAccommodations.entity';
import { DayAssignments } from '../../src/db/entities/DayAssignments.entity';
import { DayNotes } from '../../src/db/entities/DayNotes.entity';
import { Days } from '../../src/db/entities/Days.entity';
import { JourneyPhotos } from '../../src/db/entities/JourneyPhotos.entity';
import { JourneyTrips } from '../../src/db/entities/JourneyTrips.entity';
import { Journeys } from '../../src/db/entities/Journeys.entity';
import { PackingBags } from '../../src/db/entities/PackingBags.entity';
import { PackingItems } from '../../src/db/entities/PackingItems.entity';
import { Photos } from '../../src/db/entities/Photos.entity';
import { Places } from '../../src/db/entities/Places.entity';
import { Reservations } from '../../src/db/entities/Reservations.entity';
import { TodoItems } from '../../src/db/entities/TodoItems.entity';
import { Tours } from '../../src/db/entities/Tours.entity';
import { TrekPhotos } from '../../src/db/entities/TrekPhotos.entity';
import { TripFiles } from '../../src/db/entities/TripFiles.entity';
import { TripMembers } from '../../src/db/entities/TripMembers.entity';
import { TripPhotos } from '../../src/db/entities/TripPhotos.entity';
import { Trips } from '../../src/db/entities/Trips.entity';
import { Users } from '../../src/db/entities/Users.entity';
import { TripImportLinksRepository } from '../../src/db/repositories/TripImportLinks.repository';
import { AddonsService } from '../../src/nest/addons/addons.service';
import { DomainError } from '../../src/nest/common/domain-error';
import { TrekExceptionFilter } from '../../src/nest/common/trek-exception.filter';
import { PhotoResolverService } from '../../src/nest/memories/photo-resolver.service';
import { PermissionsService } from '../../src/nest/permissions/permissions.service';
import { PlacePhotoCacheService } from '../../src/nest/place-photos/place-photo-cache.service';
import { RealtimeModule } from '../../src/nest/realtime/realtime.module';
import { StorageService } from '../../src/nest/storage/storage.service';
import { inOrder, openTrip, sealTrip } from '../../src/nest/trips/trip-archive';
import { TripTransferFiles } from '../../src/nest/trips/trip-transfer-files';
import { TripTransferService } from '../../src/nest/trips/trip-transfer.service';
import { TripsModule } from '../../src/nest/trips/trips.module';
import { createSnapshotTestDb } from '../helpers/db-mock';
import { inContext } from '../helpers/factories/context';
import { makeDayAssignment } from '../helpers/factories/itinerary';
import { makePlace } from '../helpers/factories/places';
import { deleteRows, findRow, findRows, insertRow, updateRows } from '../helpers/factories/rows';
import { makeTrip, makeDay } from '../helpers/factories/trips';
import { makeUser } from '../helpers/factories/users';
import { overrideTestConfig } from '../helpers/test-config';
import { createTestMikroOrmModule, createTestOrm, type TestOrm } from '../helpers/test-orm';
import { TestUnitOfWorkModule } from '../helpers/test-uow';
import { sessionCookie } from './harness';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TRIP_SECTIONS } from '@trek/shared';

import cookieParser from 'cookie-parser';
import { ZodValidationPipe } from 'nestjs-zod';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { Readable } from 'node:stream';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

describe('trip transfer between different accounts', () => {
  let orm: TestOrm;
  let app: INestApplication;
  let server: Server;
  let storage: StorageService;
  let a: number;
  let b: number;
  const temporary = new Set<string>();
  const post = (trip: number, user: number, method: string, data: object) =>
    request(server)
      .post('/api/trips/' + trip + '/transfer/' + method)
      .set('Cookie', sessionCookie(user))
      .send(data);
  beforeAll(async () => {
    const db = createSnapshotTestDb();
    orm = await createTestOrm(db);
    await Promise.all(
      [1, 2, 3].map((id) => makeUser(orm, { id, username: 'sample' + id, email: 'sample' + id + '@example.test' })),
    );
    const ref = await Test.createTestingModule({
      imports: [
        await TestUnitOfWorkModule.forRoot(db),
        await createTestMikroOrmModule(db),
        RealtimeModule,
        TripsModule,
      ],
    }).compile();
    app = ref.createNestApplication();
    app.use(cookieParser());
    app.useGlobalFilters(new TrekExceptionFilter());
    app.useGlobalPipes(new ZodValidationPipe());
    await app.init();
    await app.listen(0, '127.0.0.1');
    server = app.getHttpServer();
    storage = app.get(StorageService);
    a = (await makeTrip(orm, 1, { title: 'A' })).id;
    b = (await makeTrip(orm, 2, { title: 'B' })).id;
    await insertRow(orm, TripMembers, { trip: a, user: 3, invitedByRef: 1 });
  });
  afterAll(async () => {
    await Promise.all(images.map(([bucket, key]) => storage.delete(bucket, key)));
    await Promise.all([...temporary].map((key) => storage.delete('files', key)));
    await app?.close();
    await orm?.close();
  });

  function required<T>(value: T | null | undefined): T {
    if (value == null) throw new Error('Missing test image or record');
    return value;
  }
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  const images: Array<['covers' | 'places' | 'journey' | 'photos', string]> = [];
  const seedImage = async (bucket: 'covers' | 'places' | 'journey' | 'photos') => {
    const key = randomUUID() + '.png';
    images.push([bucket, key]);
    await storage.put(bucket, key, Readable.from([Buffer.from(pixel, 'base64')]));
    return key;
  };
  const readImage = async (bucket: 'covers' | 'places' | 'journey', url: string) => {
    const key = required(url.split('/').pop());
    images.push([bucket, key]);
    const { stream } = await storage.getStream(bucket, key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
    return Buffer.concat(chunks).toString('base64');
  };
  const applyTo = async (
    dest: number,
    payload: { archive: string; transferCode?: string },
    mode: 'append' | 'replace' = 'append',
  ) => {
    const body = { ...payload, mode };
    const preview = await post(dest, 2, 'preview', body).expect(200);
    await post(dest, 2, 'import', { ...body, receipt: preview.body.receipt }).expect(200);
    return preview.body;
  };

  it('moves the cover, upload, cached credit, inline and remote place pictures and an image file to independent storage', async () => {
    const cover = await seedImage('covers'),
      picture = await seedImage('places');
    const src = (await makeTrip(orm, 1, { title: 'With photos', cover_image: '/uploads/covers/' + cover })).id;
    const dst = (await makeTrip(orm, 2, { title: 'Recipient' })).id;
    const cache = app.get(PlacePhotoCacheService);
    const key = randomUUID();
    const cached = await inContext(orm, () => cache.put(key, Buffer.from(pixel, 'base64'), 'Example credit'));
    const place = await makePlace(orm, src, { name: 'Market', image_url: '/uploads/places/' + picture });
    await makePlace(orm, src, { name: 'Museum', image_url: cached.photoUrl });
    await makePlace(orm, src, { name: 'Lake', image_url: 'data:image/png;base64,' + pixel });
    await makePlace(orm, src, { name: 'Hill', image_url: 'https://example.test/hill.jpg' });
    const file = randomUUID() + '.png';
    temporary.add(file);
    const bytes = Buffer.from(pixel, 'base64');
    await storage.put('files', file, Readable.from([bytes]));
    await insertRow(orm, TripFiles, {
      trip: src,
      place: place.id,
      filename: file,
      original_name: 'map.png',
      file_size: bytes.length,
      mime_type: 'image/png',
    });
    const exp = await post(src, 1, 'export', { sections: ['plan', 'pictures', 'files'], portable: true }).expect(200);
    const { archive, transferCode } = exp.body;
    const payload = await openTrip(archive, transferCode);
    expect(JSON.stringify(payload)).not.toContain(picture);
    expect(payload.pictures).toHaveLength(5);
    await storage.delete('places', picture);
    await storage.delete('covers', cover);
    const restore = overrideTestConfig({ ENCRYPTION_KEY: randomUUID() });
    try {
      expect(await applyTo(dst, { archive, transferCode }, 'replace')).toMatchObject({ pictures: 5, files: 1 });
      const copy = await findRow(orm, Trips, { id: dst });
      expect(copy?.cover_image).toMatch(/^\/uploads\/covers\//);
      expect(await readImage('covers', required(copy?.cover_image))).toBe(pixel);
      const market = await findRow(orm, Places, { trip: dst, name: 'Market' });
      expect(market?.id).not.toBe(place.id);
      expect(await readImage('places', required(market?.image_url))).toBe(pixel);
      const lake = await findRow(orm, Places, { trip: dst, name: 'Lake' });
      expect(await readImage('places', required(lake?.image_url))).toBe(pixel);
      expect((await findRow(orm, Places, { trip: dst, name: 'Hill' }))?.image_url).toBe(
        'https://example.test/hill.jpg',
      );
      const museum = await findRow(orm, Places, { trip: dst, name: 'Museum' });
      const cacheKey = required(museum?.image_url).split('/')[4];
      expect(cacheKey).not.toBe(key);
      expect((await inContext(orm, () => cache.get(cacheKey)))?.attribution).toBe('Example credit');
      const attached = await findRow(orm, TripFiles, { trip: dst });
      temporary.add(required(attached).filename);
      expect(attached?.place_id).toBe(market?.id);
      expect((await storage.stat('files', required(attached).filename))?.size).toBe(bytes.length);
      expect(await applyTo(dst, { archive, transferCode })).toMatchObject({ pictures: 0, skippedPhotos: 5, adds: 0 });
      await deleteRows(orm, Places, { id: required(museum).id });
      await inContext(orm, () => cache.removeIfUnreferenced(cacheKey));
    } finally {
      restore();
      await deleteRows(orm, Places, { trip: src, name: 'Museum' });
      await inContext(orm, () => cache.removeIfUnreferenced(key));
    }
  });

  it('repairs a previously imported trip by mapping only empty images, respects edits and never writes on preview or stale receipt', async () => {
    const src = (await makeTrip(orm, 1, { cover_image: 'https://example.test/cover.png' })).id;
    const dst = (await makeTrip(orm, 2, { title: 'Unchanged' })).id;
    const file = await seedImage('places');
    await makePlace(orm, src, { name: 'Port', image_url: '/uploads/places/' + file });
    await makePlace(orm, src, { name: 'Cafe', image_url: 'https://example.test/cafe.png' });
    const before = await post(src, 1, 'export', { sections: ['plan'], portable: true }).expect(200);
    expect((await openTrip(before.body.archive, before.body.transferCode)).pictures).toBeUndefined();
    await applyTo(dst, before.body);
    await updateRows(orm, Places, { trip: dst, name: 'Port' }, { name: 'Updated port', notes: 'Keep me' });
    await updateRows(orm, Places, { trip: dst, name: 'Cafe' }, { image_url: 'https://example.test/mine.jpg' });
    await makePlace(orm, src, { name: 'Unmapped', image_url: 'https://example.test/unknown.jpg' });
    const photos = await post(src, 1, 'export', { sections: ['pictures'], portable: true }).expect(200);
    const body = { ...photos.body, mode: 'append' };
    const first = await post(dst, 2, 'preview', body).expect(200);
    expect(first.body).toMatchObject({ pictures: 2, skippedPhotos: 2 });
    expect((await findRow(orm, Places, { trip: dst, name: 'Updated port' }))?.image_url).toBeNull();
    await updateRows(orm, Trips, { id: dst }, { cover_image: 'https://example.test/mine.png' });
    await post(dst, 2, 'import', { ...body, receipt: first.body.receipt }).expect(409);
    const preview = await post(dst, 2, 'preview', body).expect(200);
    await expect(
      app.get(TripTransferService).apply(dst, 2, { ...body, receipt: preview.body.receipt }, true),
    ).rejects.toMatchObject({ status: 403 });
    expect(await applyTo(dst, photos.body)).toMatchObject({ pictures: 1, skippedPhotos: 3, adds: 1 });
    const updated = await findRow(orm, Places, { trip: dst, name: 'Updated port' });
    expect(updated?.notes).toBe('Keep me');
    expect(await readImage('places', required(updated?.image_url))).toBe(pixel);
    expect((await findRow(orm, Places, { trip: dst, name: 'Cafe' }))?.image_url).toBe('https://example.test/mine.jpg');
    expect((await findRow(orm, Trips, { id: dst }))?.cover_image).toBe('https://example.test/mine.png');
    expect(await applyTo(dst, photos.body, 'replace')).toMatchObject({ pictures: 3, skippedPhotos: 1, removes: 3 });
    expect(
      await readImage('places', required((await findRow(orm, Places, { id: required(updated).id }))?.image_url)),
    ).toBe(pixel);
    expect(await findRows(orm, Places, { trip: dst })).toHaveLength(2);
  });

  it('opens album copies in a private linked journey, preserves captions and skips duplicates, videos and foreign photos', async () => {
    const src = (await makeTrip(orm, 1, { title: 'Photo trip' })).id;
    const dst = (await makeTrip(orm, 2, { title: 'Photo recipient' })).id;
    const journal = await insertRow(orm, Journeys, { title: 'My journal', user: 1, created_at: 1, updated_at: 1 });
    await insertRow(orm, JourneyTrips, { journey: journal, trip: src, added_at: 1 });
    const key = await seedImage('journey');
    const photo = await insertRow(orm, TrekPhotos, {
      provider: 'local',
      file_path: 'journey/' + key,
      taken_at: '2026-01-02T10:00:00Z',
    });
    await insertRow(orm, JourneyPhotos, { journey: journal, photo, caption: 'Blue lake', created_at: 1 });
    await insertRow(orm, TripPhotos, { trip: src, user: 1, photo });
    const foreign = await insertRow(orm, TrekPhotos, { provider: 'immich', asset_id: 'not-exported', owner: 3 });
    await insertRow(orm, TripPhotos, { trip: src, user: 3, photo: foreign, shared: 0 });
    const video = await insertRow(orm, TrekPhotos, {
      provider: 'local',
      file_path: 'journey/movie.mov',
      media_type: 'video',
    });
    await insertRow(orm, JourneyPhotos, { journey: journal, photo: video, created_at: 1 });
    const legacy = await seedImage('photos');
    await insertRow(orm, Photos, { trip: src, filename: legacy, original_name: 'original.png', caption: 'Old trip' });
    const provider = await insertRow(orm, TrekPhotos, {
      provider: 'immich',
      owner: 1,
      asset_id: 'asset-private',
      passphrase: 'not-a-transfer-field',
    });
    await insertRow(orm, TripPhotos, { trip: src, user: 1, photo: provider });
    const enabled = vi.spyOn(app.get(AddonsService), 'isAddonEnabled').mockResolvedValue(true);
    const read = vi
      .spyOn(app.get(PhotoResolverService), 'readForTransfer')
      .mockResolvedValue(Buffer.from(pixel, 'base64'));
    try {
      enabled.mockResolvedValueOnce(false);
      await post(src, 1, 'export', { sections: ['album'] }).expect(424);
      const part = await post(src, 1, 'export', { sections: ['album'], photoRange: [1, 1] }).expect(200);
      expect((await openTrip(part.body.archive)).album).toHaveLength(1);
      await post(src, 1, 'export', { sections: ['album'], photoRange: [6, 10] }).expect(422);
      const result = await post(src, 1, 'export', { sections: ['album'], portable: true }).expect(200);
      expect(read).toHaveBeenCalledTimes(1);
      expect(read).toHaveBeenCalledWith(provider, 1);
      const payload = await openTrip(result.body.archive, result.body.transferCode);
      expect(payload.album).toHaveLength(3);
      expect(JSON.stringify(payload)).not.toMatch(/asset-private|not-exported|not-a-transfer-field/);
      expect(await applyTo(dst, result.body)).toMatchObject({ album: 3 });
      const link = await findRow(orm, JourneyTrips, { trip: dst });
      const journey = required(link).journey_id;
      expect(await findRow(orm, Journeys, { id: journey })).toMatchObject({ user_id: 2 });
      const rows = await findRows(orm, JourneyPhotos, { journey });
      expect(rows).toHaveLength(3);
      await inOrder(rows, async (row) => {
        expect(row.shared).toBe(0);
        const image = await findRow(orm, TrekPhotos, { id: row.photo_id });
        expect(await readImage('journey', required(image?.file_path))).toBe(pixel);
        if (row.caption === 'Blue lake') expect(image?.taken_at).toBe('2026-01-02T10:00:00Z');
      });
      expect(rows.map((p) => p.caption)).toContain('Blue lake');
      expect(await applyTo(dst, result.body)).toMatchObject({ album: 0, adds: 0, skippedPhotos: 3 });
      const more = await insertRow(orm, TrekPhotos, {
        provider: 'local',
        file_path: 'journey/' + (await seedImage('journey')),
      });
      await insertRow(orm, JourneyPhotos, { journey: journal, photo: more, created_at: 2 });
      const next = await post(src, 1, 'export', { sections: ['album'], portable: true }).expect(200);
      expect(await applyTo(dst, next.body)).toMatchObject({ album: 1, skippedPhotos: 3 });
      const last = await findRow(orm, JourneyPhotos, { journey, sort_order: 3 });
      expect(
        await readImage(
          'journey',
          required((await findRow(orm, TrekPhotos, { id: required(last).photo_id }))?.file_path),
        ),
      ).toBe(pixel);
      await insertRow(orm, JourneyTrips, { journey: journal, trip: dst, added_at: 1 });
      const split = await post(src, 1, 'export', { sections: ['album'] }).expect(200);
      // The first photo has a separate direct link to this trip. The later
      // journal-only photo no longer has an unambiguous trip.
      const scoped = (await openTrip(split.body.archive)).album;
      expect(scoped).toHaveLength(3);
      expect(scoped?.some((p) => !p.legacy && p.id === more)).toBe(false);
    } finally {
      enabled.mockRestore();
      read.mockRestore();
    }
  });

  it('only reads legacy place photos belonging to the chosen trip and limits artwork ranges', async () => {
    const id = (await makeTrip(orm, 1)).id;
    const filename = await seedImage('photos');
    await insertRow(orm, Photos, { trip: id, filename, original_name: 'old.png' });
    await makePlace(orm, id, { image_url: '/uploads/photos/' + filename });
    const unrelated = await makePlace(orm, id, { image_url: '/uploads/photos/another-trip.png' });
    await post(id, 1, 'export', { sections: ['pictures'] }).expect(422);
    const first = await post(id, 1, 'export', { sections: ['pictures'], photoRange: [1, 1] }).expect(200);
    expect((await openTrip(first.body.archive)).pictures).toMatchObject([{ data: pixel }]);
    await updateRows(
      orm,
      Places,
      { id: unrelated.id },
      { image_url: '/api/maps/place-photo/missing-' + randomUUID() + '/bytes' },
    );
    await post(id, 1, 'export', { sections: ['pictures'] }).expect(422);
  });

  it('rejects broken or unsafe image sources and discards staged photos on a failed transaction', async () => {
    const src = (await makeTrip(orm, 1)).id;
    const dst = (await makeTrip(orm, 2)).id;
    const place = await makePlace(orm, src, { image_url: '/uploads/places/../private.png' });
    await post(src, 1, 'export', { sections: ['pictures'] }).expect(422);
    await updateRows(orm, Places, { id: place.id }, { image_url: '/uploads/places/' + randomUUID() + '.png' });
    await post(src, 1, 'export', { sections: ['pictures'] }).expect(422);
    await updateRows(orm, Places, { id: place.id }, { image_url: 'data:image/png;base64,' + pixel });
    const result = await post(src, 1, 'export', { sections: ['plan', 'pictures'], portable: true }).expect(200);
    const payload = await openTrip(result.body.archive, result.body.transferCode);
    const code = String(result.body.transferCode);
    await inOrder(
      [
        [{ id: 1, data: 'bm90LWEtcGhvdG8=' }],
        [{ id: 1, url: '/uploads/places/trust.png' }],
        [
          { id: 0, url: 'https://example.test/a.png' },
          { id: 0, data: pixel },
        ],
      ],
      async (pictures) => {
        const archive = await sealTrip({ ...payload, pictures }, code);
        const preview = await post(dst, 2, 'preview', { archive, transferCode: code, mode: 'append' });
        expect([400, 422]).toContain(preview.status);
      },
    );
    // A staged cache entry must be removed along with the upload if saving either reference fails.
    const extra = await makePlace(orm, src, { name: 'Map picture' });
    const full = await post(src, 1, 'export', { sections: ['plan', 'pictures'], portable: true }).expect(200);
    const source = await openTrip(full.body.archive, full.body.transferCode);
    source.pictures?.push({ id: extra.id, data: pixel, credit: 'Attribution' });
    const copyCode = String(full.body.transferCode);
    const body = { archive: await sealTrip(source, copyCode), transferCode: copyCode, mode: 'append' };
    const preview = await post(dst, 2, 'preview', body).expect(200);
    const put = vi.spyOn(storage, 'put');
    const reject = vi
      .spyOn(TripImportLinksRepository.prototype, 'setArtwork')
      .mockRejectedValueOnce(new DomainError(409, 'Conflict'));
    try {
      await post(dst, 2, 'import', { ...body, receipt: preview.body.receipt }).expect(409);
      const staged = put.mock.calls.find(([category]) => category === 'places');
      expect(await storage.exists('places', required(staged)[1])).toBe(false);
      const cached = put.mock.calls.find(([category]) => category === 'photos-google');
      expect(await storage.exists('photos-google', required(cached)[1])).toBe(false);
      expect(await findRows(orm, Places, { trip: dst })).toHaveLength(0);
    } finally {
      put.mockRestore();
      reject.mockRestore();
    }
  });

  it('lets a member transfer shared data and replace only their own private list', async () => {
    const src = (await makeTrip(orm, 1)).id;
    const dst = (await makeTrip(orm, 2)).id;
    await insertRow(orm, TripMembers, { trip: src, user: 3, invitedByRef: 1 });
    await insertRow(orm, TripMembers, { trip: dst, user: 3, invitedByRef: 2 });
    await insertRow(orm, PackingItems, { trip: src, name: 'Owner only', owner: 1, is_private: 1 });
    const bag = await insertRow(orm, PackingBags, { trip: src, name: 'Cabin', user: 3 });
    await insertRow(orm, PackingItems, { trip: src, name: 'Camera', owner: 3, is_private: 1, bag });
    await insertRow(orm, PackingItems, { trip: dst, name: 'Owner medicine', owner: 2, is_private: 1 });
    await insertRow(orm, PackingItems, { trip: dst, name: 'Old bag', owner: 3, is_private: 1 });
    await insertRow(orm, TodoItems, { trip: src, name: 'Check in' });
    await insertRow(orm, TodoItems, { trip: dst, name: 'Old task' });
    const exp = await post(src, 3, 'export', { sections: ['todos', 'private'], portable: true }).expect(200);
    const decoded = await openTrip(exp.body.archive, exp.body.transferCode);
    expect(decoded.rows.packing_items?.map((p) => p.name)).toEqual(['Camera']);
    const body = { ...exp.body, mode: 'replace' };
    const review = await post(dst, 3, 'preview', body).expect(200);
    expect(review.body).toMatchObject({ removes: 2, todos: 1, packing: 1 });
    const reviewed = { ...body, receipt: review.body.receipt };
    await post(dst, 2, 'import', reviewed).expect(409);
    await post(dst, 3, 'import', reviewed).expect(200);
    expect((await findRows(orm, TodoItems, { trip: dst })).map((v) => v.name)).toEqual(['Check in']);
    expect(await findRow(orm, PackingItems, { trip: dst, owner: 2 })).toMatchObject({ name: 'Owner medicine' });
    expect(await findRow(orm, PackingItems, { trip: dst, owner: 3 })).toMatchObject({ name: 'Camera' });
    expect(await findRow(orm, PackingBags, { trip: dst, name: 'Cabin' })).toMatchObject({ user_id: 3 });
    expect(await applyTo(dst, exp.body)).toMatchObject({ packing: 1 });
    const again = await post(dst, 3, 'preview', { ...exp.body, mode: 'append' }).expect(200);
    expect(again.body.adds).toBe(0);
  });

  it('uses shared place links for member photo repairs, keeps protected settings and attributes uploads to the actor', async () => {
    const src = (await makeTrip(orm, 1, { title: 'New trip', cover_image: 'https://example.test/source.png' })).id;
    const dst = (await makeTrip(orm, 2, { title: 'Local edits', cover_image: 'https://example.test/original.png' })).id;
    await insertRow(orm, TripMembers, { trip: src, user: 3, invitedByRef: 1 });
    await insertRow(orm, TripMembers, { trip: dst, user: 3, invitedByRef: 2 });
    await makePlace(orm, src, { name: 'Station', image_url: 'https://example.test/platform.png' });
    const file = randomUUID() + '.txt';
    temporary.add(file);
    await storage.put('files', file, Readable.from([Buffer.from('map')]));
    await insertRow(orm, TripFiles, {
      trip: src,
      filename: file,
      original_name: 'map.txt',
      file_size: 3,
      mime_type: 'text/plain',
    });
    const original = await post(src, 1, 'export', { sections: ['plan'], portable: true }).expect(200);
    await applyTo(dst, original.body);
    await updateRows(orm, Places, { trip: dst }, { name: 'Edited' });
    const photos = await post(src, 3, 'export', { sections: ['pictures', 'files'], portable: true }).expect(200);
    const append = { ...photos.body, mode: 'append' };
    const first = await post(dst, 3, 'preview', append).expect(200);
    expect(first.body).toMatchObject({ keepCover: true, pictures: 1, skippedPhotos: 1 });
    await post(dst, 3, 'import', { ...append, receipt: first.body.receipt }).expect(200);
    const copy = required(await findRow(orm, TripFiles, { trip: dst }));
    temporary.add(copy.filename);
    expect(copy.uploaded_by).toBe(3);
    expect(await findRow(orm, Places, { trip: dst })).toMatchObject({
      name: 'Edited',
      image_url: 'https://example.test/platform.png',
    });
    const payload = await post(src, 3, 'export', { sections: ['plan', 'pictures'], portable: true }).expect(200);
    const replace = { ...payload.body, mode: 'replace' };
    const review = await post(dst, 3, 'preview', replace).expect(200);
    expect(review.body).toMatchObject({ keepSettings: true, keepCover: true });
    await post(dst, 3, 'import', { ...replace, receipt: review.body.receipt }).expect(200);
    expect(await findRow(orm, Trips, { id: dst })).toMatchObject({
      title: 'Local edits',
      user_id: 2,
      cover_image: 'https://example.test/original.png',
    });
    expect(await findRow(orm, Places, { trip: dst })).toMatchObject({ name: 'Station' });
    const perms = app.get(PermissionsService);
    await perms.savePermissions({ trip_edit: 'trip_member', trip_cover_upload: 'trip_member' });
    try {
      const expanded = await post(dst, 3, 'preview', replace).expect(200);
      expect(expanded.body).toMatchObject({ keepSettings: false, keepCover: false });
      await post(dst, 3, 'import', { ...replace, receipt: expanded.body.receipt }).expect(200);
      expect(await findRow(orm, Trips, { id: dst })).toMatchObject({
        title: 'New trip',
        user_id: 2,
        cover_image: 'https://example.test/source.png',
      });
    } finally {
      await perms.savePermissions({ trip_edit: 'trip_owner', trip_cover_upload: 'trip_owner' });
    }
  });

  it('checks each permission at preview and import, including revocation and empty replacements', async () => {
    const src = (await makeTrip(orm, 1)).id;
    const dst = (await makeTrip(orm, 2)).id;
    await insertRow(orm, TripMembers, { trip: dst, user: 3, invitedByRef: 2 });
    await insertRow(orm, TodoItems, { trip: dst, name: 'Keep' });
    const exp = await post(src, 1, 'export', { sections: ['todos', 'files'] }).expect(200);
    const body = { ...exp.body, mode: 'replace' };
    await post(dst, 1, 'preview', body).expect(404);
    const preview = await post(dst, 3, 'preview', body).expect(200);
    const reviewed = { ...body, receipt: preview.body.receipt };
    const perms = app.get(PermissionsService);
    await perms.savePermissions({ file_delete: 'trip_owner' });
    try {
      await post(dst, 3, 'preview', { ...body, mode: 'append' }).expect(200);
      expect((await post(dst, 3, 'preview', body).expect(403)).body.permission).toBe('file_delete');
      await post(dst, 3, 'import', reviewed).expect(403);
    } finally {
      await perms.savePermissions({ file_delete: 'trip_member' });
    }
    // Revoke access after the first check and before the write transaction.
    const revoke = vi.spyOn(app.get(TripTransferFiles), 'stage').mockImplementationOnce(async () => {
      await deleteRows(orm, TripMembers, { trip: dst, user: 3 });
    });
    try {
      await post(dst, 3, 'import', reviewed).expect(404);
      expect(revoke).toHaveBeenCalledOnce();
    } finally {
      revoke.mockRestore();
    }
    await post(dst, 3, 'preview', body).expect(404);
    await post(dst, 3, 'import', reviewed).expect(404);
    await post(dst, 3, 'export', { sections: ['todos'] }).expect(404);
    expect(await findRow(orm, TodoItems, { trip: dst })).toMatchObject({ name: 'Keep' });
  });

  it('does not grant guest creation via a member budget import', async () => {
    const src = (await makeTrip(orm, 1)).id;
    const dst = (await makeTrip(orm, 2)).id;
    await insertRow(orm, TripMembers, { trip: dst, user: 3, invitedByRef: 2 });
    await insertRow(orm, BudgetItems, { trip: src, name: 'Tickets', total_price: 30, paidByUser: 1 });
    const data = await post(src, 1, 'export', { sections: ['money'], portable: true }).expect(200);
    const body = { ...data.body, mode: 'append' };
    expect((await post(dst, 3, 'preview', body).expect(403)).body.permission).toBe('add_guest');
    await post(dst, 3, 'import', { ...body, receipt: '0'.repeat(64) }).expect(403);
    expect(await findRows(orm, TripMembers, { trip: dst })).toHaveLength(1);
    expect(await findRows(orm, BudgetItems, { trip: dst })).toHaveLength(0);
  });

  it('keeps album imports and later exports in each importing account', async () => {
    const src = (await makeTrip(orm, 1)).id;
    const dst = (await makeTrip(orm, 2)).id;
    await insertRow(orm, TripMembers, { trip: dst, user: 3, invitedByRef: 2 });
    const photo = await insertRow(orm, TrekPhotos, {
      provider: 'local',
      file_path: 'journey/' + (await seedImage('journey')),
    });
    await insertRow(orm, TripPhotos, { trip: src, user: 1, photo });
    const enabled = vi.spyOn(app.get(AddonsService), 'isAddonEnabled').mockResolvedValue(true);
    try {
      const exp = await post(src, 1, 'export', { sections: ['album'], portable: true }).expect(200);
      const body = { ...exp.body, mode: 'append' };
      const first = await post(dst, 3, 'preview', body).expect(200);
      await post(dst, 3, 'import', { ...body, receipt: first.body.receipt }).expect(200);
      const owner = await post(dst, 2, 'export', { sections: ['album'] }).expect(200);
      expect((await openTrip(owner.body.archive)).album).toHaveLength(0);
      expect(await applyTo(dst, exp.body)).toMatchObject({ album: 1 });
      const member = await post(dst, 3, 'export', { sections: ['album'] }).expect(200);
      expect((await openTrip(member.body.archive)).album).toHaveLength(1);
      const repeat = await post(dst, 3, 'preview', body).expect(200);
      expect(repeat.body).toMatchObject({ album: 0, skippedPhotos: 1 });
      expect(await findRows(orm, JourneyTrips, { trip: dst })).toHaveLength(2);
      await inOrder(await findRows(orm, JourneyTrips, { trip: dst }), async (link) => {
        const row = required(await findRow(orm, JourneyPhotos, { journey: link.journey_id }));
        const image = required(await findRow(orm, TrekPhotos, { id: row.photo_id }));
        expect(await readImage('journey', required(image.file_path))).toBe(pixel);
      });
    } finally {
      enabled.mockRestore();
    }
  });

  it('rejects outsiders, unreviewed changes, forged files and stale or cross-mode previews', async () => {
    await post(a, 3, 'export', { sections: ['plan'] }).expect(200);
    await post(a, 2, 'export', { sections: ['plan'] }).expect(404);
    await post(a, 1, 'export', { sections: [] }).expect(400);
    const exp = await post(a, 1, 'export', { sections: ['todos'] }).expect(200);
    const archive = String(exp.body.archive);
    const body = { archive, mode: 'replace' };
    await post(b, 2, 'preview', { ...body, archive: archive + 'a' }).expect(400);
    await post(b, 2, 'import', body).expect(400);
    const preview = await post(b, 2, 'preview', body).expect(200);
    const reviewed = { ...body, receipt: preview.body.receipt };
    await post(b, 2, 'import', { ...reviewed, mode: 'append' }).expect(409);
    await insertRow(orm, TodoItems, { trip: b, name: 'Changed after preview' });
    await post(b, 2, 'import', reviewed).expect(409);
    expect(await findRows(orm, TodoItems, { trip: b })).toHaveLength(1);
  });

  it('copies the complete selected trip, remaps relationships and lets B download the independent attachment', async () => {
    const day = await makeDay(orm, a, { title: 'A day' });
    const place = await makePlace(orm, a, { name: 'Station', lat: 35, lng: 135 });
    await insertRow(orm, Tours, { place: place.id, tourTypeRef: 'hike' });
    const stop = await makeDayAssignment(orm, day.id, place.id, { leg_transport_mode: 'walk' });
    await insertRow(orm, DayNotes, { day: day.id, trip: a, text: 'Meet at platform 7' });
    const stay = await insertRow(orm, DayAccommodations, {
      trip: a,
      place: place.id,
      startDay: day.id,
      endDay: day.id,
      notes: 'Check in',
    });
    const booking = await insertRow(orm, Reservations, {
      trip: a,
      day: day.id,
      place: place.id,
      assignment: stop.id,
      accommodation_id: String(stay),
      title: 'Rail ticket',
      type: 'train',
    });
    const item = await insertRow(orm, BudgetItems, {
      trip: a,
      name: 'Train',
      total_price: 50,
      reservation: booking,
      paidByUser: 1,
      ticket_json: JSON.stringify({ items: [{ name: 'Adult', price: '50', parts: [1, 3] }] }),
    });
    await insertRow(orm, BudgetItemPayers, { budgetItem: item, user: 1, amount: 50 });
    await insertRow(orm, PackingItems, { trip: a, name: 'Passport', owner: 1, is_private: 1 });
    await insertRow(orm, PackingItems, { trip: a, name: 'Hidden', owner: 3, is_private: 1 });
    await insertRow(orm, PackingItems, { trip: a, name: 'Bag' });
    await insertRow(orm, TodoItems, { trip: a, name: 'Reserve' });
    const filename = randomUUID() + '.txt';
    temporary.add(filename);
    await storage.put('files', filename, Readable.from([Buffer.from('sample ticket')]));
    await insertRow(orm, TripFiles, {
      trip: a,
      filename,
      original_name: 'ticket.txt',
      reservation: booking,
      file_size: 13,
      mime_type: 'text/plain',
    });
    const exp = await post(a, 1, 'export', { sections: TRIP_SECTIONS }).expect(200);
    const body = { archive: exp.body.archive, mode: 'replace' };
    const preview = await post(b, 2, 'preview', body).expect(200);
    expect(preview.body).toMatchObject({
      target: 'B',
      source: 'A',
      guests: 2,
      files: 1,
      packing: 2,
      tours: 1,
      assignments: 1,
    });
    expect((await findRow(orm, Trips, { id: b }))?.title).toBe('B');
    await storage.delete('files', filename);
    temporary.delete(filename);
    await post(b, 2, 'import', { ...body, receipt: preview.body.receipt }).expect(200);
    const copied = await findRow(orm, TripFiles, { trip: b });
    if (!copied) throw new Error('Missing imported copied');
    expect(copied).toBeTruthy();
    temporary.add(copied.filename);
    expect(copied.filename).not.toBe(filename);
    const fileUrl = '/api/trips/' + b + '/files/' + copied.id + '/download';
    const download = await request(server).get(fileUrl).set('Cookie', sessionCookie(2)).expect(200);
    expect(download.text ?? Buffer.from(download.body as Uint8Array).toString()).toBe('sample ticket');
    await request(server).get(fileUrl).set('Cookie', sessionCookie(1)).expect(404);
    expect(await findRow(orm, Trips, { id: b })).toMatchObject({ title: 'A', user_id: 2 });
    expect(await findRows(orm, PackingItems, { trip: b })).toHaveLength(2);
    expect(await findRow(orm, PackingItems, { trip: b, is_private: 1 })).toMatchObject({
      owner_id: 2,
      name: 'Passport',
    });
    const placeB = await findRow(orm, Places, { trip: b });
    if (!placeB) throw new Error('Missing imported placeB');
    const dayB = await findRow(orm, Days, { trip: b });
    if (!dayB) throw new Error('Missing imported dayB');
    expect(await findRow(orm, Tours, { place: placeB.id })).toBeTruthy();
    expect(await findRow(orm, DayNotes, { trip: b })).toMatchObject({ day_id: dayB.id, text: 'Meet at platform 7' });
    const stopB = await findRow(orm, DayAssignments, { day: dayB.id });
    if (!stopB) throw new Error('Missing imported stopB');
    expect(stopB).toMatchObject({ place_id: placeB.id, leg_transport_mode: 'walk' });
    const stayB = await findRow(orm, DayAccommodations, { trip: b });
    if (!stayB) throw new Error('Missing imported stayB');
    const bookingB = await findRow(orm, Reservations, { trip: b });
    if (!bookingB) throw new Error('Missing imported bookingB');
    expect(Number(bookingB.accommodation_id)).toBe(stayB.id);
    expect(copied.reservation_id).toBe(bookingB.id);
    expect(bookingB.assignment_id).toBe(stopB.id);
    const cost = await findRow(orm, BudgetItems, { trip: b });
    if (!cost) throw new Error('Missing imported cost');
    const payer = await findRow(orm, BudgetItemPayers, { budgetItem: cost.id });
    if (!payer) throw new Error('Missing imported payer');
    expect(payer.amount).toBe(50);
    const receiptGuest = await findRow(orm, Users, { is_guest: 1, display_name: 'sample3' });
    expect(receiptGuest?.id).toBeGreaterThan(3);
    expect(JSON.parse(cost.ticket_json ?? 'null')).toEqual({
      items: [{ name: 'Adult', price: '50', parts: [payer.user_id, receiptGuest?.id] }],
    });
    expect(await findRow(orm, Users, { id: payer.user_id })).toMatchObject({ is_guest: 1, display_name: 'sample1' });
    expect(await findRows(orm, TodoItems, { trip: b })).toHaveLength(1);
    const append = { ...body, mode: 'append' };
    const again = await post(b, 2, 'preview', append).expect(200);
    expect(again.body).toMatchObject({ adds: 0, guests: 0, removes: 0 });
    await post(b, 2, 'import', { ...append, receipt: again.body.receipt }).expect(200);
  });

  it('allows the new account to import even after the source account and original bytes are gone', async () => {
    const { user } = await makeUser(orm, { username: 'former', email: 'former@example.test' });
    const src = (await makeTrip(orm, user.id, { title: 'Former trip' })).id;
    const dst = (await makeTrip(orm, 2, { title: 'New account' })).id;
    const filename = randomUUID() + '.txt';
    temporary.add(filename);
    await storage.put('files', filename, Readable.from([Buffer.from('portable')]));
    await insertRow(orm, TripFiles, {
      trip: src,
      filename,
      uploadedByRef: user.id,
      original_name: 'pass.txt',
      mime_type: 'text/plain',
      file_size: 8,
    });
    await insertRow(orm, PackingItems, { trip: src, name: 'Personal list', owner: user.id, is_private: 1 });
    await insertRow(orm, BudgetItems, { trip: src, name: 'Fare', total_price: 24, paidByUser: user.id });
    const exp = await post(src, user.id, 'export', { sections: TRIP_SECTIONS }).expect(200);
    await storage.delete('files', filename);
    temporary.delete(filename);
    await deleteRows(orm, Trips, { id: src });
    await deleteRows(orm, Users, { id: user.id });
    expect(await findRow(orm, Users, { id: user.id })).toBeFalsy();
    const data = { archive: exp.body.archive, mode: 'replace' };
    const preview = await post(dst, 2, 'preview', data).expect(200);
    expect(preview.body).toMatchObject({ files: 1, packing: 1, budget: 1, guests: 1 });
    await post(dst, 2, 'import', { ...data, receipt: preview.body.receipt }).expect(200);
    const file = await findRow(orm, TripFiles, { trip: dst });
    if (!file) throw new Error('Missing independent file');
    temporary.add(file.filename);
    expect(file.uploaded_by).toBe(2);
    const downloaded = await request(server)
      .get('/api/trips/' + dst + '/files/' + file.id + '/download')
      .set('Cookie', sessionCookie(2))
      .expect(200);
    expect(downloaded.text ?? Buffer.from(downloaded.body as Uint8Array).toString()).toBe('portable');
    expect(await findRow(orm, PackingItems, { trip: dst })).toMatchObject({ owner_id: 2, is_private: 1 });
    expect(await findRow(orm, Users, { display_name: 'former' })).toMatchObject({ is_guest: 1 });
  });

  it('matches attachments by content and reconnects a later files-only delivery to an imported booking', async () => {
    const src = (await makeTrip(orm, 1, { title: 'Train' })).id;
    const dst = (await makeTrip(orm, 2, { title: 'Train copy' })).id;
    const reservation = await insertRow(orm, Reservations, { trip: src, title: 'Seat 15', type: 'train' });
    async function attach(trip: number, text: string) {
      const filename = randomUUID() + '.txt';
      temporary.add(filename);
      await storage.put('files', filename, Readable.from([Buffer.from(text)]));
      await insertRow(orm, TripFiles, {
        trip,
        filename,
        original_name: 'ticket.txt',
        file_size: text.length,
        ...(trip === src ? { reservation } : {}),
      });
    }
    await attach(src, '15-A');
    await attach(src, '15-B');
    await attach(dst, '15-A');
    await attach(dst, '15-C');
    const add = async (sections: string[]) => {
      const exp = await post(src, 1, 'export', { sections }).expect(200);
      const data = { archive: exp.body.archive, mode: 'append' };
      const preview = await post(dst, 2, 'preview', data).expect(200);
      await post(dst, 2, 'import', { ...data, receipt: preview.body.receipt }).expect(200);
      return preview.body;
    };
    await add(['plan']);
    expect(await add(['files'])).toMatchObject({ adds: 1, skips: 1 });
    const files = await findRows(orm, TripFiles, { trip: dst });
    for (const file of files) temporary.add(file.filename);
    expect(files).toHaveLength(3);
    const booking = await findRow(orm, Reservations, { trip: dst });
    expect(booking?.id).not.toBe(reservation);
    expect(files.filter((f) => f.reservation_id === booking?.id)).toHaveLength(1);
    expect(await add(['files'])).toMatchObject({ adds: 0, skips: 2 });
  });

  it('refuses incomplete and oversize attachments before issuing an archive', async () => {
    const src = (await makeTrip(orm, 1, { title: 'Files' })).id;
    const key = randomUUID();
    await insertRow(orm, TripFiles, { trip: src, filename: key, original_name: 'ticket.txt', file_size: 10 });
    const stat = { key, size: 10, mtimeMs: 0 };
    const chunk = Buffer.alloc(1024 * 1024);
    const read = vi
      .spyOn(storage, 'getStream')
      .mockResolvedValueOnce({ stream: Readable.from([Buffer.from('short')]), stat })
      .mockResolvedValueOnce({ stream: Readable.from(Array.from({ length: 25 }, () => chunk)), stat });
    try {
      await post(src, 1, 'export', { sections: ['files'] }).expect(409);
      await post(src, 1, 'export', { sections: ['files'] }).expect(413);
    } finally {
      read.mockRestore();
    }
  });

  it('blocks demo file writes and cleans up a staged copy if B edits the trip during upload', async () => {
    const src = (await makeTrip(orm, 1, { title: 'Source files' })).id;
    const dst = (await makeTrip(orm, 2, { title: 'Receiving files' })).id;
    const filename = randomUUID();
    temporary.add(filename);
    await storage.put('files', filename, Readable.from([Buffer.from('train')]));
    await insertRow(orm, TripFiles, { trip: src, filename, original_name: 'ticket', file_size: 5 });
    const service = app.get(TripTransferService);
    const files = app.get(TripTransferFiles);
    const { archive } = await service.exportTrip(src, 1, ['files', 'todos']);
    const { receipt } = await service.preview(dst, 2, { archive, mode: 'replace' });
    const body = { archive, mode: 'replace' as const, receipt };
    const stage = files.stage.bind(files);
    let copy: string | undefined;
    const spy = vi.spyOn(files, 'stage').mockImplementationOnce(async (snapshot, ids, names) => {
      await stage(snapshot, ids, names);
      copy = [...names.values()][0];
      await insertRow(orm, TodoItems, { trip: dst, name: 'Concurrent edit' });
    });
    try {
      await expect(service.apply(dst, 2, body, true)).rejects.toMatchObject({ status: 403 });
      expect(spy).not.toHaveBeenCalled();
      await expect(service.apply(dst, 2, body, false)).rejects.toMatchObject({ status: 409 });
      expect(spy).toHaveBeenCalledOnce();
      if (!copy) throw new Error('No staged copy');
      expect(await storage.exists('files', copy)).toBe(false);
      expect(await storage.exists('files', filename)).toBe(true);
      expect(await findRows(orm, TripFiles, { trip: dst })).toEqual([]);
      expect(await findRow(orm, TodoItems, { trip: dst })).toMatchObject({ name: 'Concurrent edit' });
    } finally {
      spy.mockRestore();
      if (copy) temporary.add(copy);
    }
  });

  it('scopes packing exports and preserves the other lists during replacement', async () => {
    const src = (await makeTrip(orm, 1, { title: 'Packing source', description: 'Plan only' })).id;
    const dst = (await makeTrip(orm, 2, { title: 'Packing destination' })).id;
    const bag = await insertRow(orm, PackingBags, { trip: src, name: 'Carry-on', user: 1 });
    await insertRow(orm, PackingItems, { trip: src, name: 'Medicine', owner: 1, is_private: 1, bag });
    await insertRow(orm, PackingItems, { trip: src, name: 'Map' });
    await insertRow(orm, PackingItems, { trip: dst, name: 'Keep shared' });
    await insertRow(orm, PackingItems, { trip: dst, name: 'Previous', owner: 2, is_private: 1 });
    await insertRow(orm, PackingItems, { trip: dst, name: 'Other member', owner: 3, is_private: 1 });
    const shared = await post(src, 1, 'export', { sections: ['packing'] }).expect(200);
    const decoded = await openTrip(shared.body.archive);
    expect(decoded.header.description).toBeNull();
    expect(decoded.rows.packing_bags).toEqual([]);
    expect(decoded.rows.packing_items?.map((p) => p.name)).toEqual(['Map']);
    const exp = await post(src, 1, 'export', { sections: ['private'] }).expect(200);
    const data = { archive: exp.body.archive, mode: 'replace' };
    const preview = await post(dst, 2, 'preview', data).expect(200);
    expect(preview.body).toMatchObject({ packing: 1, removes: 1 });
    await post(dst, 2, 'import', { ...data, receipt: preview.body.receipt }).expect(200);
    expect((await findRows(orm, PackingItems, { trip: dst })).map((p) => p.name).sort()).toEqual([
      'Keep shared',
      'Medicine',
      'Other member',
    ]);
    const copiedBag = await findRow(orm, PackingBags, { trip: dst });
    expect(copiedBag).toMatchObject({ name: 'Carry-on', user_id: 2 });
    expect(await findRow(orm, PackingItems, { trip: dst, name: 'Medicine' })).toMatchObject({
      bag_id: copiedBag?.id,
      owner_id: 2,
      is_private: 1,
    });
    expect((await findRow(orm, Trips, { id: dst }))?.title).toBe('Packing destination');
  });

  it('restores the previous data if insertion fails after the replacement started', async () => {
    const src = (await makeTrip(orm, 1, { title: 'Rollback source' })).id;
    const dst = (await makeTrip(orm, 2, { title: 'Rollback destination' })).id;
    await insertRow(orm, TodoItems, { trip: src, name: 'New' });
    await insertRow(orm, TodoItems, { trip: dst, name: 'Keep me' });
    const exp = await post(src, 1, 'export', { sections: ['todos'] }).expect(200);
    const data = { archive: exp.body.archive, mode: 'replace' };
    const preview = await post(dst, 2, 'preview', data).expect(200);
    const fail = vi
      .spyOn(TripImportLinksRepository.prototype, 'add')
      .mockRejectedValueOnce(new DomainError(409, 'Simulated conflict'));
    try {
      await post(dst, 2, 'import', { ...data, receipt: preview.body.receipt }).expect(409);
      expect(fail).toHaveBeenCalledOnce();
    } finally {
      fail.mockRestore();
    }
    expect((await findRows(orm, TodoItems, { trip: dst })).map((t) => t.name)).toEqual(['Keep me']);
  });

  it('moves the selected trip across installations and keeps foreign ids separate on later exports', async () => {
    const src = (await makeTrip(orm, 1, { title: 'Local trip' })).id;
    const dst = (await makeTrip(orm, 2, { title: 'Cloud trip' })).id;
    await insertRow(orm, TripMembers, { trip: dst, user: 1, invitedByRef: 2 });
    const day = await makeDay(orm, src, { title: 'Arrival' });
    const place = await makePlace(orm, src, { name: 'Port', lat: 35, lng: 135 });
    await insertRow(orm, Tours, { place: place.id, tourTypeRef: 'hike' });
    await makeDayAssignment(orm, day.id, place.id);
    await insertRow(orm, DayNotes, { trip: src, day: day.id, text: 'Exit 3' });
    const booking = await insertRow(orm, Reservations, { trip: src, day: day.id, title: 'Express', type: 'train' });
    await insertRow(orm, BudgetItems, { trip: src, name: 'Train', total_price: 40, paidByUser: 1 });
    await insertRow(orm, PackingItems, { trip: src, name: 'Passport', owner: 1, is_private: 1 });
    await insertRow(orm, PackingItems, { trip: src, name: 'Adapter' });
    const task = await insertRow(orm, TodoItems, { trip: src, name: 'Buy tickets' });
    const filename = randomUUID() + '.txt';
    temporary.add(filename);
    await storage.put('files', filename, Readable.from([Buffer.from('train')]));
    await insertRow(orm, TripFiles, {
      trip: src,
      filename,
      original_name: 'ticket.txt',
      mime_type: 'text/plain',
      file_size: 5,
      reservation: booking,
    });
    const send = async () => {
      const response = await post(src, 1, 'export', { sections: TRIP_SECTIONS, portable: true }).expect(200);
      return { archive: String(response.body.archive), transferCode: String(response.body.transferCode) };
    };
    const first = await send();
    const legacy = await post(src, 1, 'export', { sections: ['todos'] }).expect(200);
    expect(first.archive).toMatch(/^TREK-TRIP-2\./);
    expect(first.transferCode).toHaveLength(43);
    expect(first.archive).not.toContain(first.transferCode);
    const snapshot = await openTrip(first.archive, first.transferCode);
    await updateRows(orm, TodoItems, { id: task }, { name: 'Renamed at source' });
    await insertRow(orm, TodoItems, { trip: src, name: 'Check in' });
    const later = await send();
    expect(later.transferCode).not.toBe(first.transferCode);
    const restore = overrideTestConfig({ ENCRYPTION_KEY: randomUUID() });
    try {
      const otherHost = await send();
      const body = { ...first, mode: 'replace' };
      await post(dst, 2, 'preview', { archive: legacy.body.archive, mode: 'append' }).expect(400);
      await post(dst, 2, 'preview', { archive: first.archive, mode: 'append' }).expect(400);
      await post(dst, 2, 'preview', { ...body, transferCode: later.transferCode }).expect(400);
      await post(dst, 2, 'preview', { ...body, archive: first.archive + 'a' }).expect(400);
      await post(dst, 1, 'preview', body).expect(403);
      const preview = await post(dst, 2, 'preview', body).expect(200);
      expect(preview.body).toMatchObject({ guests: 1, packing: 2, files: 1, tours: 1, notes: 1, reservations: 1 });
      const reviewed = { ...body, receipt: preview.body.receipt };
      await post(dst, 2, 'import', { ...reviewed, transferCode: later.transferCode }).expect(400);
      await post(dst, 2, 'import', { ...reviewed, ...later }).expect(409);
      await post(dst, 2, 'import', reviewed).expect(200);
      expect((await findRow(orm, BudgetItems, { trip: dst }))?.paid_by_user_id).toBeGreaterThan(3);
      expect(await findRow(orm, PackingItems, { trip: dst, is_private: 1 })).toMatchObject({ owner_id: 2 });
      const copied = await findRow(orm, TripFiles, { trip: dst });
      if (!copied) throw new Error('Missing portable attachment');
      temporary.add(copied.filename);
      expect(copied.reservation_id).toBe((await findRow(orm, Reservations, { trip: dst }))?.id);
      const download = await request(server)
        .get('/api/trips/' + dst + '/files/' + copied.id + '/download')
        .set('Cookie', sessionCookie(2))
        .expect(200);
      expect(download.text ?? Buffer.from(download.body as Uint8Array).toString()).toBe('train');
      await updateRows(orm, TodoItems, { trip: dst }, { name: 'Edited on cloud' });
      const next = { ...later, mode: 'append' };
      const plan = await post(dst, 2, 'preview', next).expect(200);
      expect(plan.body).toMatchObject({ adds: 1, guests: 0, removes: 0 });
      await post(dst, 2, 'import', { ...next, receipt: plan.body.receipt }).expect(200);
      expect((await findRows(orm, TodoItems, { trip: dst })).map((r) => r.name).sort()).toEqual([
        'Check in',
        'Edited on cloud',
      ]);
      expect((await post(dst, 2, 'preview', next).expect(200)).body.adds).toBe(0);
      // Another installation using the same row numbers has no mapping to the renamed task.
      expect((await post(dst, 2, 'preview', { ...otherHost, mode: 'append' }).expect(200)).body.adds).toBeGreaterThan(
        0,
      );

      const file = snapshot.rows.trip_files?.[0];
      if (!file) throw new Error('Missing file');
      const reject = async () => {
        const archive = await sealTrip(snapshot, first.transferCode);
        await post(dst, 2, 'preview', { ...body, archive }).expect(400);
      };
      file.original_name = 'unsafe.html';
      await reject();
      file.original_name = 'safe.txt';
      file.file_size = 4;
      await reject();
      file.file_size = 5;
      file.filename = 'private';
      await reject();
      expect(await findRows(orm, TodoItems, { trip: dst })).toHaveLength(2);
    } finally {
      restore();
    }
  });

  it('adds only missing items across later exports regardless of renames on both sides', async () => {
    const src = (await makeTrip(orm, 1, { title: 'Source' })).id;
    const dst = (await makeTrip(orm, 2, { title: 'Keep title' })).id;
    await makeDay(orm, src, { title: 'Day A' });
    await makeDay(orm, dst, { title: 'Keep day' });
    await insertRow(orm, TodoItems, { trip: src, name: 'First' });
    await insertRow(orm, TodoItems, { trip: dst, name: 'First' });
    await insertRow(orm, TodoItems, { trip: dst, name: 'B only' });
    const transfer = async () => {
      const exp = await post(src, 1, 'export', { sections: ['plan', 'todos'] }).expect(200);
      const data = { archive: exp.body.archive, mode: 'append' };
      const preview = await post(dst, 2, 'preview', data).expect(200);
      await post(dst, 2, 'import', { ...data, receipt: preview.body.receipt }).expect(200);
    };
    await transfer();
    await updateRows(orm, TodoItems, { trip: src, name: 'First' }, { name: 'A edited' });
    await updateRows(orm, TodoItems, { trip: dst, name: 'First' }, { name: 'B edited' });
    await insertRow(orm, TodoItems, { trip: src, name: 'New' });
    await transfer();
    await transfer();
    expect((await findRows(orm, TodoItems, { trip: dst })).map((r) => r.name).sort()).toEqual([
      'B edited',
      'B only',
      'New',
    ]);
    expect((await findRow(orm, Days, { trip: dst }))?.title).toBe('Keep day');
    expect((await findRow(orm, Trips, { id: dst }))?.title).toBe('Keep title');
  });
});
