import { ADDON_IDS } from '../../addons';
import { TripImportLinks } from '../../db/entities/TripImportLinks.entity';
import type { TripImportLinksRepository } from '../../db/repositories/TripImportLinks.repository';
import { AddonsService } from '../addons/addons.service';
import { DomainError } from '../common/domain-error';
import { readImageHeader } from '../common/image-header';
import { MAX_PLACE_IMAGE_SIZE } from '../common/place-image-upload';
import { AllowedFileTypesService } from '../files/allowed-file-types.service';
import { MAX_FILE_SIZE, isUploadTypeAllowed } from '../files/files.constants';
import { PhotoResolverService } from '../memories/photo-resolver.service';
import { PlacePhotoCacheService } from '../place-photos/place-photo-cache.service';
import { StorageService } from '../storage/storage.service';
import type { ServedCategory } from '../storage/storage.types';
import { externalPicture } from './portable-trip';
import {
  inOrder,
  sourceNamespace,
  tooLarge,
  type Archive,
  type Artwork,
  type AlbumImage,
  type Target,
} from './trip-archive';
import type { Plan } from './trip-transfer-plan';
import { InjectRepository } from '@mikro-orm/nestjs';
import { Injectable } from '@nestjs/common';
import type { TripTransferMode, TripSection, TripPhotoRange } from '@trek/shared';

import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';

function invalid(): never {
  throw new DomainError(422, 'Photo unavailable or invalid');
}

// Imported bytes can only become raster images. Never use a source filename,
// a declared MIME type, or a path supplied by an archive for storage.
function photoType(bytes: Buffer, cached = false) {
  if (bytes.length > MAX_PLACE_IMAGE_SIZE) tooLarge();
  const header = readImageHeader(bytes);
  if (header) {
    const { mimeType, width, height } = header;
    if (width * height > (cached ? 4000000 : 64000000)) invalid();
    if (mimeType === 'image/png' && !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) invalid();
    return mimeType.slice(6);
  }
  if (
    !cached &&
    bytes.length > 12 &&
    /^GIF8[79]a$/.test(bytes.toString('latin1', 0, 6)) &&
    bytes.readUInt16LE(6) * bytes.readUInt16LE(8) > 0
  )
    return 'gif';
  if (!cached && bytes.length > 24 && bytes.toString('latin1', 4, 12) === 'ftypavif') return 'avif';
  if (!cached && bytes.length > 24 && /^ftyphei[cx]$/.test(bytes.toString('latin1', 4, 12))) return 'heic';
  return invalid();
}

function decode(data: string) {
  const bytes = Buffer.from(data, 'base64');
  if (bytes.toString('base64') !== data) invalid();
  return bytes;
}

function limit(total: number) {
  if (total > 24 * 1024 * 1024) tooLarge();
}

export function albumKey(source: Archive, member?: number, photo?: AlbumImage) {
  const group = photo?.legacy ? 'legacy' : 'album';
  const namespace = sourceNamespace(source);
  return [member === undefined ? namespace : namespace + '/member-' + member, group, photo?.id ?? 0].join('/');
}

function planPhotos(source: Archive, target: Target, plan: Plan, mode: TripTransferMode, allowed: string) {
  const existing = new Map(target.rows.places?.map((p) => [Number(p.id), p.image_url]));
  const pictures: Array<{ photo: Artwork; targetId: number }> = [];
  const album: AlbumImage[] = [];
  let skipped = 0;
  let replaced = 0;
  let bytes = (source.rows.trip_files ?? []).reduce((sum, file) => sum + Number(file.file_size), 0);
  const check = (data: string, cached = false) => {
    const buffer = decode(data);
    bytes += buffer.length;
    limit(bytes);
    return photoType(buffer, cached);
  };
  for (const photo of source.pictures ?? []) {
    if ('data' in photo) check(photo.data, photo.credit !== undefined);
    const targetId = photo.id === 0 ? 0 : plan.places.get(photo.id);
    const current = targetId === 0 ? target.cover : existing.get(Number(targetId));
    if (targetId === undefined || (targetId === 0 && target.keepCover) || (current && mode === 'append')) {
      skipped++;
      continue;
    }
    if (current) replaced++;
    pictures.push({ photo, targetId });
  }
  const known = new Map(target.links.map((l) => [l.source_key, l.target_id]));
  const galleryIds = new Set(target.gallery?.photos.map((p) => p.id));
  for (const photo of source.album ?? []) {
    const type = check(photo.data);
    if (Buffer.byteLength(photo.data, 'base64') > MAX_FILE_SIZE) tooLarge();
    if (!isUploadTypeAllowed('photo.' + (type === 'jpeg' ? 'jpg' : type), 'image/' + type, allowed)) invalid();
    const previous = known.get(albumKey(source, target.member, photo));
    if (previous && galleryIds.has(previous)) skipped++;
    else album.push(photo);
  }
  return {
    pictures,
    album,
    skipped,
    replaced,
    gallery: target.gallery,
    member: target.member,
    uploads: pictures.some((p) => 'data' in p.photo) || album.length > 0,
  };
}

type PhotoPlan = ReturnType<typeof planPhotos>;
export class PhotoStage {
  urls = new Map<number, string>();
  names = new Map<AlbumImage, string>();
  cleanups: Array<() => Promise<void>> = [];
  async discard() {
    await Promise.allSettled(this.cleanups.map((clean) => clean()));
  }
}

@Injectable()
export class TripTransferPhotos {
  constructor(
    @InjectRepository(TripImportLinks) private readonly repo: TripImportLinksRepository,
    private readonly storage: StorageService,
    private readonly cache: PlacePhotoCacheService,
    private readonly resolver: PhotoResolverService,
    private readonly addons: AddonsService,
    private readonly allowed: AllowedFileTypesService,
  ) {}

  private async requireJourney() {
    if (!(await this.addons.isAddonEnabled(ADDON_IDS.JOURNEY)))
      throw new DomainError(424, 'Enable the Journey addon for album photos');
  }

  async plan(source: Archive, target: Target, plan: Plan, mode: TripTransferMode) {
    if (source.album?.length) await this.requireJourney();
    return planPhotos(source, target, plan, mode, source.album?.length ? await this.allowed.get() : '');
  }

  // Resolve scope alongside the trip snapshot. No network or storage I/O inside the transaction.
  async select(id: number, owner: number, sections: TripSection[], range?: TripPhotoRange) {
    const slice = <T>(rows: T[]) => (range ? rows.slice(range[0] - 1, range[1]) : rows);
    const pictures = sections.includes('pictures')
      ? slice((await this.repo.artwork(id)).filter((p) => p.image_url))
      : undefined;
    const source = sections.includes('album') ? await this.repo.photoSources(id, owner) : undefined;
    const album = source ? slice([...source.photos, ...source.legacy]) : undefined;
    if (range && !pictures?.length && !album?.length) invalid();
    if (album?.length) await this.requireJourney();
    return { pictures, album };
  }

  private async read(category: ServedCategory, key: string, remaining: number) {
    if (!key || key.includes('/') || key.includes('\\') || key.startsWith('.')) invalid();
    const { stream } = await this.storage.getStream(category, key);
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of stream) {
      const part = Buffer.from(chunk as Uint8Array);
      total += part.length;
      if (total > remaining) tooLarge();
      chunks.push(part);
    }
    return Buffer.concat(chunks);
  }

  private async artwork(id: number, url: string, remaining: number, trip: number): Promise<Artwork> {
    if (externalPicture.safeParse(url).success) return { id, url };
    const upload = /^\/uploads\/(covers|places)\/([^/?#]+)$/.exec(url);
    if (upload && upload[1] === (id === 0 ? 'covers' : 'places')) {
      const bytes = await this.read(id === 0 ? 'covers' : 'places', upload[2], remaining);
      return { id, data: bytes.toString('base64') };
    }
    const legacy = /^\/uploads\/photos\/([^/?#]+)$/.exec(url);
    if (id && legacy && (await this.repo.ownsLegacyPhoto(trip, legacy[1]))) {
      return { id, data: (await this.read('photos', legacy[1], remaining)).toString('base64') };
    }
    const inline = /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,(.+)$/i.exec(url);
    if (inline) return { id, data: inline[1] };
    const proxy = /^\/api\/maps\/place-photo\/([^/]+)\/bytes$/.exec(url);
    if (id && proxy) {
      const placeId = decodeURIComponent(proxy[1]);
      const key = await this.cache.serveKey(placeId);
      if (!key) invalid();
      const meta = await this.cache.get(placeId);
      const bytes = await this.read('photos-google', key, remaining);
      return { id, data: bytes.toString('base64'), credit: meta?.attribution ?? null };
    }
    return invalid();
  }

  async collect(
    source: Archive,
    owner: number,
    total: number,
    selection: Awaited<ReturnType<TripTransferPhotos['select']>>,
  ) {
    const id = source.header.id;
    const remaining = () => 24 * 1024 * 1024 - total;
    const add = (bytes: Buffer, cached = false) => {
      photoType(bytes, cached);
      total += bytes.length;
      limit(total);
    };
    try {
      if (selection.pictures) {
        const pictures: Artwork[] = [];
        await inOrder(selection.pictures, async (row) => {
          if (!row.image_url) return;
          const photo = await this.artwork(row.id, row.image_url, remaining(), id);
          if ('data' in photo) add(decode(photo.data), photo.credit !== undefined);
          pictures.push(photo);
        });
        source.pictures = pictures;
      }
      if (selection.album) {
        const album: AlbumImage[] = [];
        await inOrder(selection.album, async (photo) => {
          const legacy = 'filename' in photo;
          let bytes: Buffer | null;
          if (legacy) bytes = await this.read('photos', photo.filename, remaining());
          else {
            const local = /^journey\/([^/]+)$/.exec(photo.file_path ?? '');
            bytes = local
              ? await this.read('journey', local[1], remaining())
              : await this.resolver.readForTransfer(photo.id, owner);
          }
          if (!bytes) invalid();
          add(bytes);
          album.push({
            id: photo.id,
            legacy,
            data: bytes.toString('base64'),
            caption: photo.caption,
            takenAt: photo.taken_at,
          });
        });
        source.album = album;
      }
    } catch (error) {
      if (error instanceof DomainError) throw error;
      invalid();
    }
  }

  /**
   * @txStandalone A unique, unreferenced cache entry can be collected independently of the trip.
   * @txIndependent The cache write requires object storage. Its deferred removal runs only on failure,
   * after rollback. The trip references themselves all commit together in save().
   */
  private async stageCache(stage: PhotoStage, data: string, credit: string | null) {
    const key = 'import-' + randomUUID();
    stage.cleanups.push(() => this.cache.removeIfUnreferenced(key));
    const copy = await this.cache.put(key, decode(data), credit);
    return copy.photoUrl;
  }

  async stage(plan: PhotoPlan, stage: PhotoStage) {
    const write = async (category: 'covers' | 'places' | 'journey', data: string) => {
      const bytes = decode(data);
      const type = photoType(bytes);
      const name = randomUUID() + '.' + (type === 'jpeg' ? 'jpg' : type);
      stage.cleanups.push(() => this.storage.delete(category, name));
      await this.storage.put(category, name, Readable.from([bytes]), { contentType: 'image/' + type });
      return name;
    };
    await inOrder(plan.pictures, async ({ photo, targetId }) => {
      if ('url' in photo) stage.urls.set(targetId, photo.url);
      else if (photo.credit !== undefined && targetId !== 0) {
        stage.urls.set(targetId, await this.stageCache(stage, photo.data, photo.credit));
      } else {
        const category = targetId === 0 ? 'covers' : 'places';
        const name = await write(category, photo.data);
        stage.urls.set(targetId, '/uploads/' + category + '/' + name);
      }
    });
    await inOrder(plan.album, async (photo) => {
      stage.names.set(photo, await write('journey', photo.data));
    });
  }

  async save(
    source: Archive,
    id: number,
    owner: number,
    plan: PhotoPlan,
    stage: PhotoStage,
    resolve: (id: number) => number,
  ) {
    await inOrder(stage.urls, ([place, url]) => this.repo.setArtwork(id, place === 0 ? 0 : resolve(place), url));
    if (!stage.names.size) return;
    const gallery = plan.gallery?.id ?? (await this.repo.newAlbum(id, owner, source.header.title));
    if (!plan.gallery) await this.repo.remember(id, albumKey(source, plan.member), gallery);
    let order = plan.gallery?.photos.reduce((last, p) => Math.max(last, p.sort_order ?? 0), -1) ?? -1;
    await inOrder(stage.names, async ([photo, name]) => {
      const inserted = await this.repo.albumPhoto(gallery, name, photo.caption, photo.takenAt, ++order);
      await this.repo.remember(id, albumKey(source, plan.member, photo), inserted);
    });
  }
}
