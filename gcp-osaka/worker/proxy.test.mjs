import assert from 'node:assert/strict';
import test from 'node:test';
import { proxy } from './proxy.mjs';

const env = { TREK_ORIGIN: 'https://origin.example/', TREK_PUBLIC_HOST: 'trek.example.workers.dev', TREK_ORIGIN_TOKEN: 'example-test-token-which-is-long-enough' };
test('keeps the fixed origin, query, POST and cookies; replaces spoofed proxy headers', async () => {
  const request = new Request('https://trek.example.workers.dev/api/trips?q=a%20b', { method: 'POST', body: 'saved data', headers: { Cookie: 'session=test', 'X-Trek-Origin-Token': 'spoofed', 'X-Forwarded-For': 'spoofed', 'X-Trek-Client-IP': 'spoofed', 'CF-Connecting-IP': '192.0.2.1', Origin: 'https://trek.example.workers.dev' } });
  const response = await proxy(request, env, async forwarded => {
    assert.equal(forwarded.url, 'https://origin.example/api/trips?q=a%20b');
    assert.equal(forwarded.method, 'POST');
    assert.equal(await forwarded.text(), 'saved data');
    assert.equal(forwarded.headers.get('Cookie'), 'session=test');
    assert.equal(forwarded.headers.get('Origin'), 'https://trek.example.workers.dev');
    assert.equal(forwarded.headers.get('X-Trek-Origin-Token'), env.TREK_ORIGIN_TOKEN);
    assert.equal(forwarded.headers.get('X-Trek-Client-IP'), '192.0.2.1');
    assert.equal(forwarded.headers.get('X-Forwarded-For'), null);
    return new Response('ok', { headers: { 'Set-Cookie': 'session=next; Secure; HttpOnly; Path=/' } });
  });
  assert.equal(response.headers.get('Set-Cookie'), 'session=next; Secure; HttpOnly; Path=/');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});
test('streams SSE and preserves its content type', async () => {
  const response = await proxy(new Request('https://trek.example.workers.dev/api/events'), env, async () => new Response('data: updated\n\n', { headers: { 'Content-Type': 'text/event-stream' } }));
  assert.equal(response.headers.get('Content-Type'), 'text/event-stream');
  assert.equal(await response.text(), 'data: updated\n\n');
});
test('rewrites origin redirects while keeping external authorization destinations', async () => {
  const request = new Request('https://trek.example.workers.dev/login');
  const own = await proxy(request, env, async () => new Response(null, { status: 302, headers: { Location: 'https://origin.example/trips/1' } }));
  assert.equal(own.headers.get('Location'), 'https://trek.example.workers.dev/trips/1');
  const external = await proxy(request, env, async () => new Response(null, { status: 302, headers: { Location: 'https://accounts.example/login' } }));
  assert.equal(external.headers.get('Location'), 'https://accounts.example/login');
});
test('refuses an unknown host, invalid origin or missing token without fetching', async () => {
  const never = () => { throw new Error('must not fetch'); };
  const request = new Request('https://trek.example.workers.dev/');
  assert.equal((await proxy(new Request('https://other.example/'), env, never)).status, 421);
  assert.equal((await proxy(request, { ...env, TREK_ORIGIN: 'http://origin.example' }, never)).status, 503);
  assert.equal((await proxy(request, { ...env, TREK_ORIGIN_TOKEN: '' }, never)).status, 503);
  assert.equal((await proxy(request, { ...env, TREK_ORIGIN: 'https://origin.example/path' }, never)).status, 503);
});
test('does not expose upstream errors or secret values', async () => {
  const response = await proxy(new Request('https://trek.example.workers.dev/'), env, async () => { throw new Error(env.TREK_ORIGIN_TOKEN); });
  assert.equal(response.status, 502);
  assert.equal((await response.text()).includes(env.TREK_ORIGIN_TOKEN), false);
});
