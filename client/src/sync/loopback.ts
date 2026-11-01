/** A local server remains reachable when the computer has no Internet access. */
export function isLoopbackServer(): boolean {
  return typeof location !== 'undefined' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
}
