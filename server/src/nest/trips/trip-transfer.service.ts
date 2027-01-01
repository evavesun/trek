import { TripImportLinks } from '../../db/entities/TripImportLinks.entity';
import type { TripImportLinksRepository } from '../../db/repositories/TripImportLinks.repository';
import { TRANSFER_TABLES, transferInsert } from '../../db/repositories/_shared/trip-transfer';
import { DomainError, forbidden } from '../common/domain-error';
import { legacyBoundIntegerText } from '../common/row-id';
import { UnitOfWork } from '../database/unit-of-work';
import { TripMembersService } from '../trip-members/trip-members.service';
import { exportArchive, inOrder, openTrip, reviewKey, type Archive, type Target } from './trip-archive';
import { TripTransferFiles } from './trip-transfer-files';
import { TripTransferPhotos, PhotoStage, albumKey } from './trip-transfer-photos';
import { mapTicket, mapTransit, paymentActors, planTransfer, type Plan } from './trip-transfer-plan';
import { transferRights } from './trip-transfer-rights';
import { TripsService } from './trips.service';
import { InjectRepository } from '@mikro-orm/nestjs';
import { Injectable } from '@nestjs/common';
import type {
  TripImportRequest,
  TripPreviewRequest,
  TripSection,
  TripTransferMode,
  TripTransferPreview,
  TripPhotoRange,
} from '@trek/shared';

@Injectable()
export class TripTransferService {
  constructor(
    @InjectRepository(TripImportLinks) private readonly repo: TripImportLinksRepository,
    private readonly uow: UnitOfWork,
    private readonly files: TripTransferFiles,
    private readonly photos: TripTransferPhotos,
    private readonly members: TripMembersService,
    private readonly trips: TripsService,
  ) {}

  private async access(id: number, actor: number) {
    const trip = await this.trips.canAccessTrip(id, actor);
    if (!trip) throw new DomainError(404, 'Trip not found');
    const owner = trip.user_id;
    const header = await this.repo.header(id, owner);
    if (!header) throw new DomainError(404, 'Trip not found');
    return { header, owner, member: actor === owner ? undefined : actor };
  }

  async exportTrip(id: number, actor: number, sections: TripSection[], portable = false, range?: TripPhotoRange) {
    const { snapshot, selection, owner } = await this.uow.transactional(async () => {
      const { header, owner } = await this.access(id, actor);
      if (!sections.includes('plan')) {
        Object.assign(header, {
          description: null,
          start_date: null,
          end_date: null,
          currency: null,
          reminder_days: null,
        });
      }
      const rows = await this.repo.readRows(id, actor, new Set(sections), false);
      const actors = new Set<number>();
      for (const table of TRANSFER_TABLES)
        for (const row of rows[table] ?? []) {
          for (const field of paymentActors(table, row)) actors.add(Number(row[field]));
          if (table === 'budget_items')
            mapTicket(row.ticket_json, (id) => {
              actors.add(id);
              return id;
            });
        }
      const people = actors.size
        ? (await this.repo.people(id, owner))
            .filter((p) => actors.has(p.id))
            .map((p) => ({ id: p.id, name: (p.display_name || p.username).slice(0, 50) }))
        : [];
      const snapshot: Archive = { header, sections, rows, people, contents: {} };
      return { snapshot, owner, selection: await this.photos.select(id, actor, sections, range) };
    });
    const total = await this.files.collect(snapshot);
    await this.photos.collect(snapshot, actor, total, selection);
    // Keep the same source identity for shared rows when another member supplies missing photos.
    return exportArchive(snapshot, owner, portable);
  }

  private async target(
    id: number,
    actor: number,
    source: Archive,
    mode: TripTransferMode,
    role: string,
  ): Promise<Target> {
    const { header, owner, member } = await this.access(id, actor);
    const rights = await transferRights(source, mode, (key) =>
      this.trips.can(key, role, owner, actor, member !== undefined),
    );
    const rows = await this.repo.readRows(id, actor, new Set(source.sections), true);
    const members = (await this.repo.people(id, owner)).map((p) => p.id);
    const links = await this.repo.links(id);
    const cover = source.pictures ? await this.repo.cover(id) : undefined;
    const mapped = source.album?.length
      ? links.find((l) => l.source_key === albumKey(source, member))?.target_id
      : undefined;
    const gallery = mapped ? await this.repo.privateAlbum(id, actor, mapped) : undefined;
    return { header, owner, member, ...rights, rows, members, links, cover, gallery };
  }

  private async prepare(id: number, actor: number, body: TripPreviewRequest, role: string) {
    const source = await openTrip(body.archive, body.transferCode);
    if (source.origin) await this.files.validatePortable(source);
    const target = await this.uow.transactional(() => this.target(id, actor, source, body.mode, role));
    const files =
      body.mode === 'append' && source.rows.trip_files?.length && target.rows.trip_files?.length
        ? await this.files.fingerprints(source, target)
        : undefined;
    const plan = planTransfer(source, target, body.mode, files);
    // Guest creation remains owner-only, just like the trip member endpoints.
    if (target.member !== undefined && plan.guests.length)
      throw forbidden('Only the owner can create payment guests', { permission: 'add_guest' });
    const photos = await this.photos.plan(source, target, plan, body.mode);
    const receipt = reviewKey(target, body.archive, body.mode);
    const { rows } = source;
    const preview: TripTransferPreview = {
      sections: source.sections,
      source: source.header.title,
      target: target.header.title,
      targetId: id,
      mode: body.mode,
      receipt,
      adds: plan.inserts.length + photos.pictures.length + photos.album.length,
      skips: plan.skips + photos.skipped,
      removes: plan.removes + photos.replaced,
      pictures: photos.pictures.length,
      album: photos.album.length,
      skippedPhotos: photos.skipped,
      keepSettings: target.keepSettings,
      keepCover: target.keepCover,
      guests: plan.guests.length,
      days: rows.days?.length ?? 0,
      places: rows.places?.length ?? 0,
      tours: rows.tours?.length ?? 0,
      assignments: rows.day_assignments?.length ?? 0,
      stays: rows.day_accommodations?.length ?? 0,
      reservations: rows.reservations?.length ?? 0,
      budget: rows.budget_items?.length ?? 0,
      packing: rows.packing_items?.length ?? 0,
      todos: rows.todo_items?.length ?? 0,
      notes: (rows.day_notes?.length ?? 0) + (rows.collab_notes?.length ?? 0),
      files: rows.trip_files?.length ?? 0,
    };
    return { source, plan, preview, photos };
  }

  async preview(id: number, actor: number, body: TripPreviewRequest, role = 'user') {
    return (await this.prepare(id, actor, body, role)).preview;
  }

  async apply(id: number, actor: number, body: TripImportRequest, uploadsBlocked: boolean, role = 'user') {
    const { source, plan, preview, photos } = await this.prepare(id, actor, body, role);
    const stale = () => new DomainError(409, 'Trip changed. Preview again.');
    if (preview.receipt !== body.receipt) throw stale();
    if (uploadsBlocked && (plan.files.size || photos.uploads))
      throw new DomainError(403, 'Uploads are disabled in demo mode');
    const names = new Map<number, string>();
    const stage = new PhotoStage();
    try {
      await this.files.stage(source, plan.files, names);
      await this.photos.stage(photos, stage);
      await this.uow.transactional(async () => {
        const target = await this.target(id, actor, source, body.mode, role);
        if (reviewKey(target, body.archive, body.mode) !== body.receipt) throw stale();
        if (body.mode === 'replace') {
          await this.repo.clearSelected(
            id,
            actor,
            new Set(source.sections),
            source.header,
            new Date().toISOString(),
            target.keepSettings ? null : target.owner,
          );
        }
        const resolve = await this.insert(id, target.owner, plan, names);
        await this.photos.save(source, id, actor, photos, stage, resolve);
      });
    } catch (error) {
      await Promise.all([this.files.discard(names), stage.discard()]);
      throw error;
    }
    return preview;
  }

  private async insert(id: number, owner: number, plan: Plan, names: Map<number, string>) {
    const generated = new Map<number, number>();
    function resolve(value: number) {
      if (value > 0) return value;
      const result = generated.get(value);
      if (!result) throw new DomainError(400, 'Trip item dependency missing');
      return result;
    }
    await inOrder(plan.guests, async (guest) => {
      const { member } = await this.members.createGuest(id, guest.name, owner);
      generated.set(guest.temp, member.id);
    });
    await inOrder(plan.inserts, async (item) => {
      const row = { ...item.data };
      for (const field of item.refs) {
        if (row[field] != null) row[field] = resolve(Number(row[field]));
      }
      if (item.table === 'reservations' && row.accommodation_id != null)
        row.accommodation_id = legacyBoundIntegerText(Number(row.accommodation_id));
      if (item.table === 'reservations' && row.metadata != null) row.metadata = mapTransit(row.metadata, resolve);
      if (item.table === 'budget_items') row.ticket_json = mapTicket(row.ticket_json, resolve);
      if (item.table === 'trip_files') {
        const name = names.get(item.sourceId);
        if (!name) throw new DomainError(400, 'Missing attachment');
        row.filename = name;
      }
      const result = await this.repo.add(transferInsert(item.table, row), item.temp != null);
      if (item.temp != null && result != null) generated.set(item.temp, result);
    });
    await inOrder(plan.links, ([key, ref]) => this.repo.remember(id, key, resolve(ref)));
    return resolve;
  }
}
