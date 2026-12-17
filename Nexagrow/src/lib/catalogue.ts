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

// Request-scoped only. No database documents or inventory cached across users.
export const catalogue = cache(async (): Promise<ShopItem[]> => {
  try {
    const products = await listProducts();
    return JSON.parse(JSON.stringify(products));
  } catch {
    return offlineProducts();
  }
});
