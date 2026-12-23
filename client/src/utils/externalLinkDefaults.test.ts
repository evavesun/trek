import { afterEach, describe, expect, it, vi } from 'vitest';
import { installExternalLinkDefaults } from './externalLinkDefaults';

let uninstall: (() => void) | undefined;
afterEach(() => {
  uninstall?.();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function link(href: string, attrs: Record<string, string> = {}) {
  const anchor = document.createElement('a');
  anchor.href = href;
  for (const [key, value] of Object.entries(attrs)) anchor.setAttribute(key, value);
  document.body.append(anchor);
  return anchor;
}
function install() {
  uninstall = installExternalLinkDefaults();
  return uninstall;
}

describe('site-wide external link defaults', () => {
  it.each([
    'https://example.org/place',
    'http://example.org',
    '//example.org/place',
    `${location.protocol}//${location.hostname}:8443/place`,
  ])('opens an external website in a new tab: %s', (href) => {
    const anchor = link(href, { target: '_self', rel: 'nofollow ugc opener' });
    install();
    expect(anchor.target).toBe('_blank');
    expect(anchor.relList.contains('noopener')).toBe(true);
    expect(anchor.relList.contains('noreferrer')).toBe(true);
    expect(anchor.relList.contains('nofollow')).toBe(true);
    expect(anchor.relList.contains('ugc')).toBe(true);
    expect(anchor.relList.contains('opener')).toBe(false);
  });

  it.each([
    '/trips/1',
    `${location.origin}/settings`,
    '#notes',
    '/api/auth/oidc/login',
    'mailto:hello@example.org',
    'tel:+81612345678',
    'geo:34.7,135.5',
    'webcal://example.org/trip.ics',
    'blob:https://example.org/file',
    'data:text/plain,hello',
    'https://[invalid',
  ])('preserves other navigation: %s', (href) => {
    const anchor = link(href);
    install();
    expect(anchor).not.toHaveAttribute('target');
    expect(anchor).not.toHaveAttribute('rel');
  });

  it('preserves downloads and existing same-origin new-tab links', () => {
    const file = link('https://example.org/report.pdf', { download: 'report.pdf', target: '_self' });
    const report = link('/report', { target: '_blank', rel: 'noopener' });
    install();
    expect(file.target).toBe('_self');
    expect(file.download).toBe('report.pdf');
    expect(report.target).toBe('_blank');
    expect(report.rel).toBe('noopener');
  });

  it('covers dynamically rendered map attribution and note links', async () => {
    install();
    const panel = document.createElement('div');
    panel.innerHTML = '<p><a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a></p>';
    document.body.append(panel);
    const note = link('https://example.org/notes');
    await Promise.resolve();
    expect(panel.querySelector('a')).toHaveAttribute('target', '_blank');
    expect(note.target).toBe('_blank');
  });

  it.each(['click', 'auxclick', 'contextmenu'])(
    'normalizes before the browser handles %s, without cancelling handlers or modifiers',
    (type) => {
      install();
      const anchor = link('https://example.org');
      const child = document.createElement('span');
      anchor.append(child);
      const handler = vi.fn((event: MouseEvent) => {
        expect(anchor.target).toBe('_blank');
        expect(event.defaultPrevented).toBe(false);
        expect(event.ctrlKey).toBe(true);
        expect(event.shiftKey).toBe(true);
        event.preventDefault(); // jsdom cannot perform the native navigation.
      });
      anchor.addEventListener(type, handler);
      const open = vi.spyOn(window, 'open');
      child.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, ctrlKey: true, shiftKey: true })
      );
      expect(handler).toHaveBeenCalledOnce();
      expect(open).not.toHaveBeenCalled();
    }
  );

  it('restores a reused anchor when it becomes an internal route, loses href, or becomes a download', async () => {
    const anchor = link('https://example.org', { rel: 'nofollow' });
    install();
    anchor.href = '/trips/1';
    await Promise.resolve();
    expect(anchor).not.toHaveAttribute('target');
    expect(anchor.rel).toBe('nofollow');
    anchor.href = 'https://example.org';
    await Promise.resolve();
    expect(anchor.target).toBe('_blank');
    anchor.setAttribute('download', 'file.pdf');
    await Promise.resolve();
    expect(anchor).not.toHaveAttribute('target');
    anchor.removeAttribute('download');
    await Promise.resolve();
    expect(anchor.target).toBe('_blank');
    anchor.removeAttribute('href');
    await Promise.resolve();
    expect(anchor).not.toHaveAttribute('target');
    expect(anchor.rel).toBe('nofollow');
  });

  it('reapplies defaults after a component updates target or rel, preserving the new baseline', async () => {
    const anchor = link('https://example.org');
    install();
    anchor.target = '_self';
    anchor.rel = 'sponsored';
    await Promise.resolve();
    expect(anchor.target).toBe('_blank');
    expect(anchor.rel).toBe('sponsored noopener noreferrer');
    anchor.href = '/trips/1';
    await Promise.resolve();
    expect(anchor.target).toBe('_self');
    expect(anchor.rel).toBe('sponsored');
  });

  it('installs once and releases observers, listeners and owned attributes on teardown', async () => {
    const anchor = link('https://example.org');
    const remove = install();
    expect(installExternalLinkDefaults()).toBe(remove);
    remove();
    expect(anchor).not.toHaveAttribute('target');
    const added = link('https://example.org/later');
    added.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    await Promise.resolve();
    expect(added).not.toHaveAttribute('target');
  });
});
