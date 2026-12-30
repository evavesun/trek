import { useState } from 'react';
const sites = ['Booking.com', 'Agoda', '日本樂天旅遊', '易遊網'];
const siteLine = /(?:^|\r?\n)訂房網站：([^\r\n]+)$/;

type StayLink = { name: string; url: string };

function safeUrl(value: string) {
  try {
    const u = new URL(value.trim());
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : '';
  } catch {
    return '';
  }
}

function readStayLinks(notes: string) {
  const links: StayLink[] = [];
  const lines = notes.split('\n');
  while (lines.length) {
    const match = lines[lines.length - 1].match(/^住宿參考：(.+) ｜ (https?:\/\/\S+)$/i);
    if (!match || !safeUrl(match[2])) break;
    links.unshift({ name: match[1], url: match[2] });
    lines.pop();
  }
  return { text: lines.join('\n'), links };
}
export function useStayBooking(open: boolean, id?: number, source?: string | null) {
  const saved = readStayLinks(source ?? '');
  const original = saved.text.match(siteLine)?.[1] ?? '';
  const key = open ? (id ?? 'new') : 'closed';
  const [lastKey, setLastKey] = useState(key);
  const [site, setSite] = useState(original);
  const [custom, setCustom] = useState(Boolean(original && !sites.includes(original)));
  const [links, setLinks] = useState(saved.links);
  // Switching stays starts a new draft. Preserve edits across renders of the same stay.
  if (lastKey !== key) {
    setLastKey(key);
    setSite(original);
    setCustom(Boolean(original && !sites.includes(original)));
    setLinks(saved.links);
  }
  const filled = links.filter((l) => l.name.trim() || l.url.trim());
  const invalid = filled.some((l) => !l.name.trim() || !safeUrl(l.url));
  const patchLink = (index: number, patch: Partial<StayLink>) =>
    setLinks((old) => old.map((link, i) => (i === index ? { ...link, ...patch } : link)));
  const notes = [
    saved.text.replace(siteLine, ''),
    site.trim() && '訂房網站：' + site.trim(),
    ...filled.map((l) => '住宿參考：' + l.name.trim() + ' ｜ ' + safeUrl(l.url)),
  ]
    .filter(Boolean)
    .join('\n');
  const changes = {
    ...(site.trim() !== original || JSON.stringify(filled) !== JSON.stringify(saved.links) ? { notes } : {}),
  };
  return {
    changes,
    invalid: invalid || (custom && !site.trim()),
    fields: (
      <>
        <fieldset className="mt-4 min-w-0">
          <legend className="mb-2 text-body font-semibold text-content">訂房網站</legend>
          <div className="grid grid-cols-2 gap-2">
            {sites.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={!custom && site === name}
                className="min-h-11 rounded-xl bg-surface-secondary text-body font-semibold text-content aria-pressed:bg-accent aria-pressed:text-accent-text"
                onClick={() => {
                  setSite(name);
                  setCustom(false);
                }}
              >
                {name}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={custom}
              className="min-h-11 rounded-xl bg-surface-secondary text-body font-semibold text-content aria-pressed:bg-accent aria-pressed:text-accent-text"
              onClick={() => {
                if (!custom) setSite('');
                setCustom(true);
              }}
            >
              ＋ 自訂
            </button>
            <button
              type="button"
              className="min-h-11 text-body text-content-secondary"
              onClick={() => {
                setSite('');
                setCustom(false);
              }}
            >
              未指定
            </button>
          </div>
          {custom && (
            <input
              aria-label="自訂訂房網站"
              placeholder="輸入訂房網站名稱"
              className="mt-2 w-full rounded-xl bg-surface-secondary p-3 text-body text-content"
              value={site}
              onChange={(e) => setSite(e.target.value)}
            />
          )}
        </fieldset>
        <fieldset className="mt-4 min-w-0">
          <legend className="text-body font-semibold text-content">參考連結</legend>
          {links.map((link, i) => (
            <div key={i} className="mt-3 grid min-w-0 gap-2">
              <div className="flex items-center justify-between gap-2">
                {safeUrl(link.url) ? (
                  <a
                    href={safeUrl(link.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-all text-body text-content underline"
                  >
                    {link.name.trim() || '開啟連結'} ↗
                  </a>
                ) : (
                  <span>連結 {i + 1}</span>
                )}
                <button
                  type="button"
                  className="min-h-11 shrink-0 px-2 text-body text-content-secondary"
                  aria-label={'移除連結 ' + (i + 1)}
                  onClick={() => setLinks((old) => old.filter((_, j) => j !== i))}
                >
                  移除
                </button>
              </div>
              <input
                className="min-w-0 rounded-xl bg-surface-secondary p-3 text-body text-content"
                aria-label={'連結名稱 ' + (i + 1)}
                placeholder="連結名稱，例如飯店官網"
                value={link.name}
                onChange={(e) => patchLink(i, { name: e.target.value })}
              />
              <input
                type="url"
                className="min-w-0 rounded-xl bg-surface-secondary p-3 text-body text-content"
                aria-label={'連結網址 ' + (i + 1)}
                placeholder="https://"
                value={link.url}
                onChange={(e) => patchLink(i, { url: e.target.value.trim() })}
              />
            </div>
          ))}
          {invalid && (
            <p role="alert" className="mt-2 text-body">
              請填寫連結名稱與完整的 http 或 https 網址。
            </p>
          )}
          <button
            type="button"
            className="mt-2 min-h-11 w-full rounded-xl bg-surface-secondary text-body font-semibold text-content"
            onClick={() => setLinks((old) => [...old, { name: '', url: '' }])}
          >
            ＋ 新增參考連結
          </button>
        </fieldset>
      </>
    ),
  };
}
