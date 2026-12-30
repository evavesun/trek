import { describe, expect, it } from 'vitest';
import { readGuide, writeGuide } from './StopGuide';
describe('stop directions', () => {
  it('keeps ordinary multiline notes intact', () => {
    for (const text of ['', 'A\nB', 'Exit 4', '🚇 Metro\n↗ North']) expect(writeGuide(readGuide(text))).toBe(text);
  });
  it('round-trips directions and notes', () => {
    for (const via of ['', 'Line 2'])
      for (const exit of ['', 'A3'])
        for (const note of ['', 'Check in\n07:45'])
          expect(readGuide(writeGuide({ via, exit, note }))).toEqual({ via, exit, note });
  });
});
