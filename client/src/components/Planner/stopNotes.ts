// Store optional directions as readable first lines so existing note sync,
// export, and older clients still show the directions without a schema change.
export function readGuide(value: string) {
  const match = /^(?:🚇 → ([^\r\n]*)\r?\n)?(?:↗ → ([^\r\n]*)\r?\n)?/.exec(value + '\n');
  return { via: match?.[1] ?? '', exit: match?.[2] ?? '', note: value.slice(match?.[0].length ?? 0) };
}
export function writeGuide({ via, exit, note }: ReturnType<typeof readGuide>) {
  return [via && '🚇 → ' + via, exit && '↗ → ' + exit, note].filter(Boolean).join('\n');
}

export function stopDescription(raw?: string | null, notes?: string | null) {
  const reminder = readGuide(notes ?? '').note.trim();
  if (!reminder || !raw) return raw;
  return raw.startsWith(reminder + ', ') ? raw.slice(reminder.length + 2) : raw === reminder ? null : raw;
}
