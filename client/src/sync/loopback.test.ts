import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeNow } from './connectivity';
import { isLoopbackServer } from './loopback';
import { _resetNetworkMode, isEffectivelyOffline, onNetworkModeChange, setForcedOffline } from './networkMode';

afterEach(() => {
  _resetNetworkMode();
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

describe('local server without Internet', () => {
  it.each(['localhost', '127.0.0.1', '[::1]'])('recognizes %s without matching other hosts', (host) => {
    vi.stubGlobal('location', new URL(`http://${host}:4183`));
    expect(isLoopbackServer()).toBe(true);
    vi.stubGlobal('location', new URL('https://localhost.example'));
    expect(isLoopbackServer()).toBe(false);
  });

  it.each(['http://localhost:4183', 'https://trek.example'])(
    'uses actual reachability on %s, respects forced offline, and notifies on recovery',
    async (url) => {
      vi.stubGlobal('location', new URL(url));
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
      const fetchMock = vi.fn().mockRejectedValue(new TypeError('Server stopped'));
      vi.stubGlobal('fetch', fetchMock);
      expect(await probeNow()).toBe('offline');
      expect(isEffectivelyOffline()).toBe(true);
      const changed = vi.fn();
      const unsubscribe = onNetworkModeChange(changed);
      fetchMock.mockResolvedValue({
        type: 'basic',
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
      });
      expect(await probeNow()).toBe('online');
      expect(isEffectivelyOffline()).toBe(false);
      expect(changed).toHaveBeenCalledTimes(1);
      setForcedOffline(true);
      expect(isEffectivelyOffline()).toBe(true);
      setForcedOffline(false);
      fetchMock.mockRejectedValue(new TypeError('Server stopped'));
      await probeNow();
      expect(isEffectivelyOffline()).toBe(true);
      unsubscribe();
    }
  );
});
