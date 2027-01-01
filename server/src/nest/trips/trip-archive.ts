import { ENCRYPTION_KEY } from '../../config';
import type { Header, TransferRows } from '../../db/repositories/_shared/trip-transfer';
import { DomainError } from '../common/domain-error';
import { TRIP_ARCHIVE_LIMIT, type TripSection, type TripTransferMode } from '@trek/shared';

import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';

const compress = promisify(gzip);
const expand = promisify(gunzip);
const prefix = 'TREK-TRIP-1.';
const maxBytes = 48 * 1024 * 1024;

/** Limit storage work to one file at a time. Database inserts also depend on previous generated ids. */
export function inOrder<T>(items: Iterable<T>, visit: (item: T) => Promise<void>) {
  return Array.from(items).reduce<Promise<void>>((pending, item) => pending.then(() => visit(item)), Promise.resolve());
}

export interface Archive {
  header: Header;
  sections: TripSection[];
  rows: TransferRows;
  people: Array<{ id: number; name: string }>;
  contents: Record<string, string>;
}

export interface Target {
  header: Header;
  owner: number;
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

/** The server authenticates its own snapshot before reading any row, filename or member reference.
 * Different installations and keys cannot consume each other's archives. */
export async function sealTrip(snapshot: Archive) {
  const text = JSON.stringify(snapshot);
  if (Buffer.byteLength(text) > maxBytes) tooLarge();
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key('archive'), nonce);
  cipher.setAAD(Buffer.from(prefix));
  const data = cipher.update(await compress(text));
  const end = cipher.final();
  const archive = prefix + Buffer.concat([nonce, cipher.getAuthTag(), data, end]).toString('base64url');
  if (archive.length > TRIP_ARCHIVE_LIMIT) tooLarge();
  return archive;
}

export async function openTrip(archive: string): Promise<Archive> {
  try {
    const body = archive.slice(prefix.length);
    const data = Buffer.from(body, 'base64url');
    if (!archive.startsWith(prefix) || data.toString('base64url') !== body) throw new Error();
    const decipher = createDecipheriv('aes-256-gcm', key('archive'), data.subarray(0, 12));
    decipher.setAAD(Buffer.from(prefix));
    decipher.setAuthTag(data.subarray(12, 28));
    const compressed = Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
    const json = await expand(compressed, { maxOutputLength: maxBytes });
    return JSON.parse(json.toString()) as Archive;
  } catch {
    throw new DomainError(400, 'Invalid trip archive for this server');
  }
}

/** Bind approval to the exact file, account, target state and mode. Recheck inside the write transaction. */
export function reviewKey(target: Target, archive: string, mode: TripTransferMode) {
  return createHmac('sha256', key('preview')).update(archive).update(mode).update(JSON.stringify(target)).digest('hex');
}
