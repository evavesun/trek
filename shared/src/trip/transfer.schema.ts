import { idSchema } from '../common/primitives.schema';

import { z } from 'zod';

/** An authenticated snapshot, never a collection of caller-supplied database rows. */
export const TRIP_ARCHIVE_LIMIT = 32 * 1024 * 1024;
export const TRIP_SECTIONS = ['plan', 'notes', 'money', 'packing', 'private', 'todos', 'files'] as const;
const sections = z
  .array(z.enum(TRIP_SECTIONS))
  .min(1)
  .max(TRIP_SECTIONS.length)
  .refine((keys) => new Set(keys).size === keys.length);
export type TripSection = (typeof TRIP_SECTIONS)[number];
export const tripExportRequestSchema = z.strictObject({ sections });
const archive = z.string().min(50).max(TRIP_ARCHIVE_LIMIT).startsWith('TREK-TRIP-1.');
const mode = z.enum(['append', 'replace']);
const receipt = z.string().regex(/^[a-f0-9]{64}$/);
export const tripExportResponseSchema = z.object({ archive });
export const tripPreviewRequestSchema = z.strictObject({ archive, mode });
export const tripImportRequestSchema = tripPreviewRequestSchema.extend({ receipt });
const total = z.number().int().nonnegative();
export const tripPreviewResponseSchema = z.object({
  sections,
  files: total,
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
