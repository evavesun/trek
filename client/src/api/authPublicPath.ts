export function isAuthPublicPath(pathname: string): boolean {
  const publicPaths = ['/login', '/register', '/forgot-password', '/reset-password'];
  const publicPrefixes = ['/shared/', '/public/'];
  return publicPaths.includes(pathname) || publicPrefixes.some((p) => pathname.startsWith(p));
}
