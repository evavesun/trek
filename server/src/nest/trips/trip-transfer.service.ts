import { TripImportLinks } from '../../db/entities/TripImportLinks.entity';
import type { TripImportLinksRepository } from '../../db/repositories/TripImportLinks.repository';
import { TRANSFER_TABLES, transferInsert } from '../../db/repositories/_shared/trip-transfer';
import { DomainError } from '../common/domain-error';
import { legacyBoundIntegerText } from '../common/row-id';
import { UnitOfWork } from '../database/unit-of-work';
import { TripMembersService } from '../trip-members/trip-members.service';
import { exportArchive, inOrder, openTrip, reviewKey, type Archive, type Target } from './trip-archive';
import { TripTransferFiles } from './trip-transfer-files';
import { mapTicket, mapTransit, paymentActors, planTransfer, type Plan } from './trip-transfer-plan';
import { InjectRepository } from '@mikro-orm/nestjs';
import { Injectable } from '@nestjs/common';
import type { TripImportRequest, TripPreviewRequest, TripSection, TripTransferPreview } from '@trek/shared';

@Injectable()
export class TripTransferService {
  constructor(
    @InjectRepository(TripImportLinks) private readonly repo: TripImportLinksRepository,
    private readonly uow: UnitOfWork,
    private readonly files: TripTransferFiles,
    private readonly members: TripMembersService,
  ) {}

  private async header(id: number, owner: number) {
    const header = await this.repo.header(id, owner);
    if (!header) throw new DomainError(404, 'Trip not found');
    return header;
  }

  async exportTrip(id: number, owner: number, sections: TripSection[], portable = false) {
    const snapshot: Archive = await this.uow.transactional(async () => {
      const header = await this.header(id, owner);
      if (!sections.includes('plan')) {
        Object.assign(header, {
          description: null,
          start_date: null,
          end_date: null,
          currency: null,
          reminder_days: null,
        });
      }
      const rows = await this.repo.readRows(id, owner, new Set(sections), false);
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
      return { header, sections, rows, people, contents: {} };
    });
    await this.files.collect(snapshot);
    return exportArchive(snapshot, owner, portable);
  }

  private async target(id: number, owner: number, source: Archive): Promise<Target> {
    const header = await this.header(id, owner);
    const rows = await this.repo.readRows(id, owner, new Set(source.sections), true);
    const members = (await this.repo.people(id, owner)).map((p) => p.id);
    const links = await this.repo.links(id);
    return { header, owner, rows, members, links };
  }

  private async prepare(id: number, owner: number, body: TripPreviewRequest) {
    const source = await openTrip(body.archive, body.transferCode);
    if (source.origin) await this.files.validatePortable(source);
    const target = await this.uow.transactional(() => this.target(id, owner, source));
    const files =
      body.mode === 'append' && source.rows.trip_files?.length && target.rows.trip_files?.length
        ? await this.files.fingerprints(source, target)
        : undefined;
    const plan = planTransfer(source, target, body.mode, files);
    const receipt = reviewKey(target, body.archive, body.mode);
    const { rows } = source;
    const preview: TripTransferPreview = {
      sections: source.sections,
      source: source.header.title,
      target: target.header.title,
      targetId: id,
      mode: body.mode,
      receipt,
      adds: plan.inserts.length,
      skips: plan.skips,
      removes: plan.removes,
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
    return { source, plan, preview };
  }

  async preview(id: number, owner: number, body: TripPreviewRequest) {
    return (await this.prepare(id, owner, body)).preview;
  }

  async apply(id: number, owner: number, body: TripImportRequest, uploadsBlocked: boolean) {
    const { source, plan, preview } = await this.prepare(id, owner, body);
    const stale = () => new DomainError(409, 'Trip changed. Preview again.');
    if (preview.receipt !== body.receipt) throw stale();
    if (uploadsBlocked && plan.files.size) throw new DomainError(403, 'Uploads are disabled in demo mode');
    const names = new Map<number, string>();
    try {
      await this.files.stage(source, plan.files, names);
      await this.uow.transactional(async () => {
        const target = await this.target(id, owner, source);
        if (reviewKey(target, body.archive, body.mode) !== body.receipt) throw stale();
        if (body.mode === 'replace') {
          await this.repo.clearSelected(id, owner, new Set(source.sections), source.header, new Date().toISOString());
        }
        await this.insert(id, owner, plan, names);
      });
    } catch (error) {
      await this.files.discard(names);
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
  }
}
