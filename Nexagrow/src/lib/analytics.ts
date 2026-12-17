export const measurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
export function track(event: string, data: Record<string, unknown>) {
  if (!measurementId || typeof window === 'undefined') return;
  const scope = window as Window & { gtag?: (...args: unknown[]) => void };
  scope.gtag?.('event', event, data);
}
