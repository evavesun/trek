import { readFileSync } from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { APPEARANCE_SNAPSHOT_KEY, applyAppearance } from './applyAppearance';

const boot = readFileSync('public/theme-boot.js', 'utf8');
afterEach(() => {
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-custom-faint');
  localStorage.removeItem(APPEARANCE_SNAPSHOT_KEY);
});

it('replays the same safe text colors before paint and accepts an older snapshot', () => {
  applyAppearance({ darkMode: 'dark', faintTextColors: { light: '#345678', dark: '#fedcba' } });
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-custom-faint');
  new Function(boot)();
  expect(document.documentElement.style.getPropertyValue('--text-faint-custom-dark')).toBe('#fedcba');
  expect(document.documentElement.hasAttribute('data-custom-faint')).toBe(true);
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-custom-faint');
  localStorage.setItem(APPEARANCE_SNAPSHOT_KEY, JSON.stringify({ v: 1, darkMode: false }));
  expect(() => new Function(boot)()).not.toThrow();
  expect(document.documentElement.hasAttribute('data-custom-faint')).toBe(false);
});

it('does not write invalid snapshot colors to CSS', () => {
  localStorage.setItem(
    APPEARANCE_SNAPSHOT_KEY,
    JSON.stringify({ v: 1, faintTextColors: { light: 'url(bad)', dark: '#123456' } })
  );
  new Function(boot)();
  expect(document.documentElement.hasAttribute('data-custom-faint')).toBe(false);
});
