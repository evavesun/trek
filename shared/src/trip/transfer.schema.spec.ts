import {
  tripPreviewRequestSchema,
  tripImportRequestSchema,
  tripExportRequestSchema,
  tripExportResponseSchema,
} from './transfer.schema';

import { describe, expect, it } from 'vitest';

describe('trip transfer contract', () => {
  const archive = 'TREK-TRIP-1.' + 'a'.repeat(100);
  it('can transfer photos independently from the itinerary and attachments', () => {
    for (const sections of [['pictures'], ['album'], ['plan', 'pictures', 'album', 'files']]) {
      expect(tripExportRequestSchema.safeParse({ sections, portable: true }).success).toBe(true);
    }
  });
  it('limits ranges to a single photo section and inclusive positive indices', () => {
    const valid = { sections: ['album'], photoRange: [1, 3] };
    expect(tripExportRequestSchema.safeParse(valid).success).toBe(true);
    for (const photoRange of [
      [3, 2],
      [0, 10],
      [1, 50001],
    ])
      expect(tripExportRequestSchema.safeParse({ ...valid, photoRange }).success).toBe(false);
    expect(tripExportRequestSchema.safeParse({ ...valid, sections: ['pictures'] }).success).toBe(true);
    for (const sections of [[], ['plan'], ['pictures', 'plan']]) {
      expect(tripExportRequestSchema.safeParse({ ...valid, sections }).success).toBe(false);
    }
  });
  it('requires an explicit operation and binds writes to a reviewed preview', () => {
    expect(tripPreviewRequestSchema.safeParse({ archive }).success).toBe(false);
    for (const mode of ['replace', 'append']) {
      const request = { archive, mode };
      expect(tripPreviewRequestSchema.safeParse(request).success).toBe(true);
      expect(tripImportRequestSchema.safeParse(request).success).toBe(false);
      expect(tripImportRequestSchema.safeParse({ ...request, receipt: 'a'.repeat(64) }).success).toBe(true);
    }
  });
  it('only accepts a separate code with portable exports, previews and imports', () => {
    const transferCode = 'x'.repeat(43);
    const portable = { archive: 'TREK-TRIP-2.' + 'a'.repeat(100), transferCode };
    expect(tripExportRequestSchema.safeParse({ sections: ['todos'], portable: true }).success).toBe(true);
    expect(tripExportResponseSchema.safeParse(portable).success).toBe(true);
    expect(tripExportResponseSchema.safeParse({ archive, transferCode }).success).toBe(false);
    expect(tripPreviewRequestSchema.safeParse({ ...portable, mode: 'append' }).success).toBe(true);
    expect(tripPreviewRequestSchema.safeParse({ ...portable, mode: 'append', transferCode: 'short' }).success).toBe(
      false,
    );
    expect(tripPreviewRequestSchema.safeParse({ archive: portable.archive, mode: 'append' }).success).toBe(false);
    expect(tripImportRequestSchema.safeParse({ ...portable, mode: 'append', receipt: 'a'.repeat(64) }).success).toBe(
      true,
    );
    expect(
      tripImportRequestSchema.safeParse({ archive, transferCode, mode: 'append', receipt: 'a'.repeat(64) }).success,
    ).toBe(false);
  });
  it('rejects arbitrary data and account overrides', () => {
    expect(tripPreviewRequestSchema.safeParse({ archive: '{}', mode: 'append' }).success).toBe(false);
    expect(tripPreviewRequestSchema.safeParse({ archive, mode: 'replace', user_id: 1 }).success).toBe(false);
  });
});
