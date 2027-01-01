import { tripPreviewRequestSchema, tripImportRequestSchema } from './transfer.schema';

import { describe, expect, it } from 'vitest';

describe('trip transfer contract', () => {
  const archive = 'TREK-TRIP-1.' + 'a'.repeat(100);
  it('requires an explicit operation and binds writes to a reviewed preview', () => {
    expect(tripPreviewRequestSchema.safeParse({ archive }).success).toBe(false);
    for (const mode of ['replace', 'append']) {
      const request = { archive, mode };
      expect(tripPreviewRequestSchema.safeParse(request).success).toBe(true);
      expect(tripImportRequestSchema.safeParse(request).success).toBe(false);
      expect(tripImportRequestSchema.safeParse({ ...request, receipt: 'a'.repeat(64) }).success).toBe(true);
    }
  });
  it('rejects arbitrary data and account overrides', () => {
    expect(tripPreviewRequestSchema.safeParse({ archive: '{}', mode: 'append' }).success).toBe(false);
    expect(tripPreviewRequestSchema.safeParse({ archive, mode: 'replace', user_id: 1 }).success).toBe(false);
  });
});
