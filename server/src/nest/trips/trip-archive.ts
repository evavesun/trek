import { ENCRYPTION_KEY } from '../../config';
import type { TripImportLinksRepository } from '../../db/repositories/TripImportLinks.repository';
import type { Header, TransferRows } from '../../db/repositories/_shared/trip-transfer';
import { DomainError } from '../common/domain-error';
import { parsePortableTrip } from './portable-trip';
import {
  LOCAL_TRIP_PREFIX,
  PORTABLE_TRIP_PREFIX,
  TRIP_ARCHIVE_LIMIT,
  type TripSection,
  type TripTransferMode,
} from '@trek/shared';

import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';

const compress = promisify(gzip);
const expand = promisify(gunzip);
const prefix = LOCAL_TRIP_PREFIX;
const maxBytes = 48 * 1024 * 1024;

/** Limit storage work to one file at a time. Database inserts also depend on previous generated ids. */
export function inOrder<T>(items: Iterable<T>, visit: (item: T) => Promise<void>) {
  return Array.from(items).reduce<Promise<void>>((pending, item) => pending.then(() => visit(item)), Promise.resolve());
}

export type Artwork = { id: number } & ({ url: string } | { data: string; credit?: string | null });
export interface AlbumImage {
  id: number;
  legacy: boolean;
  data: string;
  caption: string | null;
  takenAt: string | null;
}

export interface Archive {
  /** Only v2 archives have a source namespace. It never grants local permissions. */
  origin?: string;
  header: Header;
  sections: TripSection[];
  rows: TransferRows;
  people: Array<{ id: number; name: string }>;
  contents: Record<string, string>;
  pictures?: Artwork[];
  album?: AlbumImage[];
}

export interface Target {
  header: Header;
  owner: number;
  /** Only set for collaborators. Private rows and mappings belong to the importer. */
  member?: number;
  keepSettings?: boolean;
  keepCover?: boolean;
  cover?: string | null;
  gallery?: Awaited<ReturnType<TripImportLinksRepository['privateAlbum']>>;
  rows: TransferRows;
  members: number[];
  links: Array<{ source_key: string; target_id: number }>;
}

function key(purpose: string) {
  if (!ENCRYPTION_KEY) throw new DomainError(503, 'Trip transfers unavailable');
  return Buffer.from(hkdfSync('sha256', ENCRYPTION_KEY, prefix, purpose, 32));
}

export function tooLarge(): never {
  throw new DomainError(413, 'Trip archive too large. Export fewer sections.');
}

/** A fresh portable key is returned separately. The installation key never leaves the server. */
export async function exportArchive(snapshot: Archive, owner: number, portable: boolean) {
  if (!portable) return { archive: await sealTrip(snapshot) };
  const transferCode = randomBytes(32).toString('base64url');
  const origin = createHmac('sha256', key('source'))
    .update(JSON.stringify([owner, snapshot.header.id]))
    .digest('hex');
  const portableTrip = { ...snapshot, origin };
  // Never issue a portable file that a receiver running this version cannot parse.
  try {
    parsePortableTrip(portableTrip);
  } catch {
    throw new DomainError(400, 'Trip data cannot be exported in this format');
  }
  const archive = await sealTrip(portableTrip, transferCode);
  return { archive, transferCode };
}

export function sourceNamespace(source: Archive) {
  return source.origin ? 'v2-' + source.origin : String(source.header.id);
}

function portableKey(code: string) {
  const bytes = Buffer.from(code, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== code) throw new Error('Invalid transfer code');
  return bytes;
}

export async function sealTrip(snapshot: Archive, code?: string) {
  const format = code === undefined ? prefix : PORTABLE_TRIP_PREFIX;
  const text = JSON.stringify(snapshot);
  if (Buffer.byteLength(text) > maxBytes) tooLarge();
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', code === undefined ? key('archive') : portableKey(code), nonce);
  cipher.setAAD(Buffer.from(format));
  const data = cipher.update(await compress(text));
  const end = cipher.final();
  const archive = format + Buffer.concat([nonce, cipher.getAuthTag(), data, end]).toString('base64url');
  if (archive.length > TRIP_ARCHIVE_LIMIT) tooLarge();
  return archive;
}

export async function openTrip(archive: string, code?: string): Promise<Archive> {
  try {
    const format = code === undefined ? prefix : PORTABLE_TRIP_PREFIX;
    if (!archive.startsWith(format) || archive.length > TRIP_ARCHIVE_LIMIT) throw new Error();
    const body = archive.slice(format.length);
    const data = Buffer.from(body, 'base64url');
    if (data.toString('base64url') !== body) throw new Error();
    const decipher = createDecipheriv(
      'aes-256-gcm',
      code === undefined ? key('archive') : portableKey(code),
      data.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(format));
    decipher.setAuthTag(data.subarray(12, 28));
    const compressed = Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
    const json = await expand(compressed, { maxOutputLength: maxBytes });
    const parsed: unknown = JSON.parse(json.toString());
    // A valid portable key authenticates the file, not the host that produced it.
    return code === undefined ? (parsed as Archive) : parsePortableTrip(parsed);
  } catch {
    throw new DomainError(400, 'Invalid trip archive or transfer code');
  }
}

/** Bind approval to the exact file, account, target state and mode. Recheck inside the write transaction. */
export function reviewKey(target: Target, archive: string, mode: TripTransferMode) {
  return createHmac('sha256', key('preview')).update(archive).update(mode).update(JSON.stringify(target)).digest('hex');
}
