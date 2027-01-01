import { DomainError } from '../common/domain-error';
import { AllowedFileTypesService } from '../files/allowed-file-types.service';
import { isUploadTypeAllowed, MAX_FILE_SIZE } from '../files/files.constants';
import { StorageService } from '../storage/storage.service';
import { inOrder, sourceNamespace, tooLarge, type Archive, type Target } from './trip-archive';
import { Injectable } from '@nestjs/common';

import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { Readable } from 'node:stream';

@Injectable()
export class TripTransferFiles {
  constructor(
    private readonly storage: StorageService,
    private readonly allowed: AllowedFileTypesService,
  ) {}

  async validatePortable(source: Archive) {
    const files = source.rows.trip_files ?? [];
    if (!files.length) return;
    const allowed = await this.allowed.get();
    let total = 0;
    for (const file of files) {
      const size = Number(file.file_size);
      total += size;
      if (size > MAX_FILE_SIZE || total > 24 * 1024 * 1024) tooLarge();
      const name = String(file.original_name);
      const mime = String(file.mime_type ?? 'application/octet-stream').toLowerCase();
      if (
        !isUploadTypeAllowed(name, mime, allowed) ||
        /^(?:text\/html|application\/(?:xml|xhtml\+xml|javascript))$/.test(mime)
      )
        throw new DomainError(400, 'Unsupported attachment type');
      const data = source.contents[String(file.id)];
      const bytes = Buffer.from(data, 'base64');
      if (bytes.length !== size || bytes.toString('base64') !== data)
        throw new DomainError(400, 'Incomplete attachment');
    }
  }

  async collect(snapshot: Archive) {
    let total = 0;
    await inOrder(snapshot.rows.trip_files ?? [], async (file) => {
      const { stream } = await this.storage.getStream('files', path.basename(String(file.filename)));
      const chunks: Buffer[] = [];
      for await (const part of stream) {
        const chunk = Buffer.from(part as Uint8Array);
        total += chunk.byteLength;
        if (total > 24 * 1024 * 1024) tooLarge();
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      if (file.file_size != null && bytes.length !== file.file_size)
        throw new DomainError(409, 'Incomplete attachment');
      snapshot.contents[String(file.id)] = bytes.toString('base64');
      file.file_size = bytes.length;
      delete file.filename;
    });
    return total;
  }

  /** Files named ticket.pdf can have the same size and different passengers.
   * Compare content for possible matches, outside the database transaction. */
  async fingerprints(source: Archive, target: Target) {
    const incoming = new Map<number, string>();
    const existing = new Map<number, string>();
    const candidates = new Set<string>();
    const key = (name: unknown, size: number) => String(name).trim().normalize('NFC').toLowerCase() + '/' + size;
    const previous = new Map(target.links.map((link) => [link.source_key, link.target_id]));
    const ids = new Set(target.rows.trip_files?.map((file) => Number(file.id)));
    for (const file of source.rows.trip_files ?? []) {
      const prior = previous.get([sourceNamespace(source), 'trip_files', file.id].join('/'));
      if (prior && ids.has(prior)) continue;
      const bytes = Buffer.from(source.contents[String(file.id)] ?? '', 'base64');
      incoming.set(Number(file.id), createHash('sha256').update(bytes).digest('hex'));
      candidates.add(key(file.original_name, bytes.length));
    }
    await inOrder(target.rows.trip_files ?? [], async (file) => {
      const size = Number(file.file_size);
      if (!candidates.has(key(file.original_name, size))) return;
      const { stream } = await this.storage.getStream('files', path.basename(String(file.filename)));
      const digest = createHash('sha256');
      let read = 0;
      for await (const part of stream) {
        const chunk = Buffer.from(part as Uint8Array);
        read += chunk.length;
        if (read > size) return;
        digest.update(chunk);
      }
      if (read === size) existing.set(Number(file.id), digest.digest('hex'));
    });
    return { incoming, existing };
  }

  /** Create independent storage objects before opening a database transaction. The caller
   * deletes only its own new objects if the target changed or a database write fails. */
  async stage(snapshot: Archive, ids: ReadonlySet<number>, names: Map<number, string>) {
    await inOrder(snapshot.rows.trip_files ?? [], async (file) => {
      const id = Number(file.id);
      if (!ids.has(id)) return;
      const bytes = Buffer.from(snapshot.contents[String(id)] ?? '', 'base64');
      if (bytes.length !== file.file_size) throw new DomainError(400, 'Incomplete attachment');
      const extension = path.extname(String(file.original_name));
      const name = randomUUID() + (/^[.][a-z0-9]{1,12}$/i.test(extension) ? extension : '');
      names.set(id, name);
      await this.storage.put('files', name, Readable.from([bytes]), {
        contentType: String(file.mime_type || 'application/octet-stream'),
      });
    });
  }

  async discard(names: Map<number, string>) {
    await Promise.allSettled([...names.values()].map((name) => this.storage.delete('files', name)));
  }
}
