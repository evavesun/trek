/** Fixed-origin HTTPS gateway. The application and its data stay on GCP. */
export async function proxy(request, env, fetchOrigin = fetch) {
  const incoming = new URL(request.url);
  if (!env.TREK_ORIGIN_TOKEN || env.TREK_ORIGIN_TOKEN.length < 32) {
    return new Response('Gateway is not configured.', { status: 503 });
  }
  let origin;
  try {
    origin = new URL(env.TREK_ORIGIN);
    if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error();
  } catch {
    return new Response('Gateway origin is not configured.', { status: 503 });
  }
  if (incoming.hostname !== env.TREK_PUBLIC_HOST) {
    return new Response('Unknown hostname.', { status: 421 });
  }
  if (incoming.protocol !== 'https:') {
    incoming.protocol = 'https:';
    return Response.redirect(incoming.toString(), 308);
  }
  const upstream = new URL(origin);
  upstream.pathname = incoming.pathname;
  upstream.search = incoming.search;
  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.set('X-Trek-Origin-Token', env.TREK_ORIGIN_TOKEN);
  headers.set('X-Forwarded-Host', incoming.host);
  headers.set('X-Forwarded-Proto', 'https');
  headers.delete('X-Forwarded-For');
  headers.delete('X-Real-IP');
  headers.delete('X-Trek-Client-IP');
  const clientIP = request.headers.get('CF-Connecting-IP');
  if (clientIP) headers.set('X-Trek-Client-IP', clientIP);
  const options = {
    method: request.method, headers, redirect: 'manual',
    ...(request.method !== 'GET' && request.method !== 'HEAD' ? { body: request.body, duplex: 'half' } : {}),
  };
  let response;
  try {
    response = await fetchOrigin(new Request(upstream, options));
  } catch {
    return new Response('Travel site is temporarily unavailable.', { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
  // Return upgrades unchanged: reconstructing a 101 would drop its WebSocket.
  if (response.status === 101) return response;
  const outgoing = new Headers(response.headers);
  const location = outgoing.get('Location');
  if (location) {
    try {
      const redirected = new URL(location, upstream);
      if (redirected.origin === origin.origin) {
        redirected.protocol = incoming.protocol;
        redirected.host = incoming.host;
        outgoing.set('Location', redirected.toString());
      }
    } catch { /* Keep an opaque upstream Location as-is. */ }
  }
  // Stream bodies untouched, including SSE, large files and range responses.
  // Authenticated data must not be cached in either the gateway or browser.
  outgoing.set('Cache-Control', 'no-store');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: outgoing });
}

export default { fetch: (request, env) => proxy(request, env) };
