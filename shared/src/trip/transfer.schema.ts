import { idSchema } from '../common/primitives.schema';

import { z } from 'zod';

/** An authenticated snapshot, never a collection of caller-supplied database rows. */
export const TRIP_ARCHIVE_LIMIT = 32 * 1024 * 1024;
export const TRIP_SECTIONS = [
  'plan',
  'pictures',
  'album',
  'notes',
  'money',
  'packing',
  'private',
  'todos',
  'files',
] as const;
const sections = z
  .array(z.enum(TRIP_SECTIONS))
  .min(1)
  .max(TRIP_SECTIONS.length)
  .refine((keys) => new Set(keys).size === keys.length);
export type TripSection = (typeof TRIP_SECTIONS)[number];
const photoIndex = z.int().min(1).max(50000);
const photoRange = z.tuple([photoIndex, photoIndex]).refine(([start, end]) => start <= end);
export type TripPhotoRange = z.infer<typeof photoRange>;
export const tripExportRequestSchema = z
  .strictObject({ sections, portable: z.boolean().optional(), photoRange: photoRange.optional() })
  .refine(
    ({ photoRange, sections }) =>
      !photoRange || (sections.length === 1 && (sections[0] === 'pictures' || sections[0] === 'album')),
  );
export const LOCAL_TRIP_PREFIX = 'TREK-TRIP-1.';
export const PORTABLE_TRIP_PREFIX = 'TREK-TRIP-2.';
const archive = z
  .string()
  .min(50)
  .max(TRIP_ARCHIVE_LIMIT)
  .refine((value) => value.startsWith(LOCAL_TRIP_PREFIX) || value.startsWith(PORTABLE_TRIP_PREFIX));
const transferCode = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/)
  .optional();
const matchingFormat = (input: { archive: string; transferCode?: string }) =>
  input.archive.startsWith(PORTABLE_TRIP_PREFIX) === (input.transferCode !== undefined);
const mode = z.enum(['append', 'replace']);
const receipt = z.string().regex(/^[a-f0-9]{64}$/);
export const tripExportResponseSchema = z.strictObject({ archive, transferCode }).refine(matchingFormat);
const preview = z.strictObject({ archive, transferCode, mode });
export const tripPreviewRequestSchema = preview.refine(matchingFormat);
export const tripImportRequestSchema = preview.extend({ receipt }).refine(matchingFormat);
export type TripExportResponse = z.infer<typeof tripExportResponseSchema>;
const total = z.number().int().nonnegative();
export const tripPreviewResponseSchema = z.object({
  sections,
  files: total,
  pictures: total.optional(),
  album: total.optional(),
  skippedPhotos: total.optional(),
  keepSettings: z.boolean().optional(),
  keepCover: z.boolean().optional(),
  guests: total,
  source: z.string(),
  target: z.string(),
  targetId: idSchema,
  mode,
  receipt,
  adds: total,
  skips: total,
  removes: total,
  days: total,
  places: total,
  tours: total,
  assignments: total,
  stays: total,
  reservations: total,
  budget: total,
  packing: total,
  todos: total,
  notes: total,
});
export type TripTransferMode = z.infer<typeof mode>;
export type TripPreviewRequest = z.infer<typeof tripPreviewRequestSchema>;
export type TripImportRequest = z.infer<typeof tripImportRequestSchema>;
export type TripTransferPreview = z.infer<typeof tripPreviewResponseSchema>;
