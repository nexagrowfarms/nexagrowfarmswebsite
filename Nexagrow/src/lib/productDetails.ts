import type { IPricing } from '@/models/Product';

export const detailLabels = {
  overview: 'Product overview',
  ingredients: 'Ingredients',
  directions: 'Directions for use',
  precautions: 'Precautions',
  nutrition: 'Nutrition information',
  storage: 'Storage',
  shelfLife: 'Shelf life and dates',
  packaging: 'Packaging and net quantity',
  quality: 'Sourcing and testing',
  labelImage: 'Back label image URL',
  report: 'Test report URL',
};

export type ProductDetails = Partial<Record<keyof typeof detailLabels, string>>;

export function parseDetails(raw: unknown): ProductDetails | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const result: ProductDetails = {};
  for (const key of Object.keys(detailLabels) as (keyof ProductDetails)[]) {
    const value = (raw as Record<string, unknown>)[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > 2000) return null;
    const text = value.trim();
    if (!text) continue;
    if (key === 'labelImage' || key === 'report') {
      try {
        const url = new URL(text);
        if (url.protocol !== 'https:' || url.username || url.password) return null;
        if (key === 'labelImage' && url.hostname !== 'res.cloudinary.com') return null;
      } catch { return null; }
    }
    result[key] = text;
  }
  return result;
}

export interface ShopItem {
  _id: string;
  name: string;
  image: string;
  galleryImages?: string[];
  pricing: IPricing[];
  gstPercentage?: number;
  details?: ProductDetails;
  isUnavailable?: boolean;
}

// Keep original catalogue names for admin and order records. Do not advertise
// legacy certification claims or the first pack's size as the whole range.
export function displayName(name: string) {
  return name.replace(/^(?:certified )?organic\s+/i, '').replace(/\s*\(100g sachet\)$/i, '');
}

export function overview(item: ShopItem) {
  if (item.details?.overview) return item.details.overview;
  if (/capsule/i.test(item.name)) return 'Moringa in capsules for those who prefer a measured format without mixing powder. Choose a bottle by capsule count.';
  if (/powder/i.test(item.name)) return 'Finely milled moringa leaves in sachets.';
  return 'Compare the available packs and contact our team for the current product label.';
}

export function packKey(pack: IPricing) {
  return JSON.stringify([pack.quantity, pack.unit, pack.sizeLabel || '']);
}
