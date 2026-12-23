export interface FaintTextColors {
  light: string;
  dark: string;
}

const DEFAULT_FAINT_TEXT_COLORS: FaintTextColors = { light: '#6b4226', dark: '#d7b69b' };

/** Only solid hex colors can reach CSS or the pre-paint snapshot. */
export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== 'string' || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value)) return null;
  return (value.length === 4 ? '#' + [...value.slice(1)].map((c) => c + c).join('') : value).toLowerCase();
}

export function normalizeFaintTextColors(raw: unknown): FaintTextColors | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<FaintTextColors>;
  const light = normalizeHexColor(value.light);
  const dark = normalizeHexColor(value.dark);
  return light && dark ? { light, dark } : null;
}

export function defaultFaintTextColors(schemeId: string): FaintTextColors {
  return schemeId === 'highContrast' ? { light: '#4b5563', dark: '#cbd5e1' } : DEFAULT_FAINT_TEXT_COLORS;
}
