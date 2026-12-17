/** Optional label stored on a pricing row (e.g. "60ml bottle") */
export type PricingLike = {
  quantity: number;
  unit: string;
  price: number;
  sizeLabel?: string;
};

const isOilName = (productName?: string) => /\boil\b/i.test(productName || '');

/**
 * Human-readable size line for product cards / PDP / cart.
 * - Uses `sizeLabel` from DB when set.
 */
export function formatPricingDisplayLabel(pricing: PricingLike, productName?: string): string {
  const label = pricing.sizeLabel?.trim();
  if (label) return label;

  const oil = isOilName(productName);
  const q = pricing.quantity;

  if (pricing.unit === 'ml') {
    return oil ? `${q}ml bottle` : `${q}ml`;
  }
  if (pricing.unit === 'mg') {
    return `${q}mg`;
  }
  if (pricing.unit === 'l') {
    return `${q}l`;
  }
  if (pricing.unit === 'gm') {
    return `${q} g`;
  }
  if (pricing.unit === 'kg') {
    return `${q} kg`;
  }
  if (pricing.unit === 'piece') {
    return `${q} pc`;
  }
  if (pricing.unit === 'dozen') {
    return `${q} dz`;
  }
  return `${q} ${pricing.unit}`;
}
