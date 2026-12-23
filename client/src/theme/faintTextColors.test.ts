import { describe, expect, it } from 'vitest';
import { normalizeFaintTextColors, normalizeHexColor } from './faintTextColors';

describe('text color validation', () => {
  it('expands shorthand and normalizes case', () => {
    expect(normalizeHexColor('#AbC')).toBe('#aabbcc');
    expect(normalizeHexColor('#ABCDEF')).toBe('#abcdef');
  });
  it.each([null, '#abcd', '#12345678', 'red', 'url(https://example.com)', '#12345g', 12])('rejects %s', (raw) => {
    expect(normalizeHexColor(raw)).toBeNull();
  });
  it('rejects partial or malformed persisted objects', () => {
    expect(normalizeFaintTextColors({ light: '#123456' })).toBeNull();
    expect(normalizeFaintTextColors({ light: '#123456', dark: 'red' })).toBeNull();
    expect(normalizeFaintTextColors({ light: '#abc', dark: '#DEF' })).toEqual({ light: '#aabbcc', dark: '#ddeeff' });
  });
});
