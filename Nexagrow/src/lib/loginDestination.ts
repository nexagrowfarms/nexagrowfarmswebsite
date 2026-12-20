const paths = /^\/(?:checkout|cart|account|my-orders|wishlist|collections\/moringa|products\/[a-f0-9]{24}|admin(?:\/(?:orders|enquiries|staff))?)?$/;

export function loginDestination(value: string | null, origin: string) {
  if (!value) return '/';
  try {
    const url = new URL(value, origin);
    if (url.origin === origin && paths.test(url.pathname)) return url.pathname;
  } catch {
    // Malformed URLs return home.
  }
  return '/';
}
