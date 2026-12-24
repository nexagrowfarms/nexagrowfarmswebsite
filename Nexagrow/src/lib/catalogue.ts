import { cache } from 'react';
import { connectDB } from '@/lib/db';
import { Product } from '@/models/Product';
import { DEFAULT_PRODUCTS } from '@/lib/defaultProducts';
import type { ShopItem } from './productDetails';

export async function listProducts() {
  if (await connectDB()) {
    const products = await Product.find({}).lean();
    const seen = new Set<string>();
    return products.filter(p => {
      const key = p.name.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  throw new Error('Catalogue unavailable');
}

export function offlineProducts() {
  return DEFAULT_PRODUCTS.map((p, index) => ({
    ...p, _id: 'seed-product-' + (index + 1), isUnavailable: true,
  }));
}

// Share one lookup between metadata and the page. A missing item is null,
// while undefined sends visitors back to the collection during an outage.
export const productById = cache(async (id: string): Promise<ShopItem | null | undefined> => {
  const seed = id.startsWith('seed-product-');
  if (!seed && !/^[a-f0-9]{24}$/.test(id)) return null;
  try {
    if (await connectDB()) {
      if (seed) return undefined;
      const product = await Product.findById(id).lean();
      return product ? JSON.parse(JSON.stringify(product)) : null;
    }
  } catch {
    // Only offline links have a safe fallback without live pricing.
  }
  return offlineProducts().find(item => item._id === id);
});

// Request-scoped only. No database documents or inventory cached across users.
export const catalogue = cache(async (): Promise<ShopItem[]> => {
  try {
    const products = await listProducts();
    return JSON.parse(JSON.stringify(products));
  } catch {
    return offlineProducts();
  }
});
