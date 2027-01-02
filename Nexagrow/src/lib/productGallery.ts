import { powderLabel, powderPhotos } from './farmPhotos';
import { displayName, type ShopItem } from './productDetails';

export const maxProductPhotos = 12;
export const maxProductPhotoBytes = 4 * 1024 * 1024;
export const productPhotoTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const legacyPhotoHosts = ['res.cloudinary.com', 'avatars.githubusercontent.com', 'lh3.googleusercontent.com',
  'images.unsplash.com', 'some-other-domain.com'];

export function parseGalleryImages(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > maxProductPhotos ||
    new Set(value).size !== value.length) return null;
  for (const source of value) {
    if (typeof source !== 'string' || source.length > 2000) return null;
    if (/^\/(?:[\w -]+\/)*[\w .-]+\.(?:png|jpe?g|webp|avif)$/i.test(source)) continue;
    try {
      const url = new URL(source);
      if (url.protocol === 'https:' && !url.port && !url.username && !url.password &&
        legacyPhotoHosts.includes(url.hostname)) continue;
    } catch { /* Invalid image URL. */ }
    return null;
  }
  return value;
}

export function productPhotos(item: Pick<ShopItem, 'name' | 'pricing' | 'details' | 'galleryImages'> & { image?: string }) {
  const name = displayName(item.name);
  const cover = { src: item.image || '', alt: name };
  const knownPhotos = [powderLabel, ...powderPhotos];
  if (item.galleryImages?.length) {
    // The cover remains authoritative for callers that still update the legacy image field.
    return [cover, ...item.galleryImages.slice(1).filter(src => src !== item.image).map((src, index) => ({
      src,
      alt: knownPhotos.find(photo => photo.src === src)?.alt ||
        (src === item.details?.labelImage ? name + ' back label' : name + ' photo ' + (index + 2)),
    }))];
  }

  const photos = [cover];
  const powder = /moringa (leaf )?powder/i.test(name) && !/capsule/i.test(name);
  if (item.details?.labelImage) {
    photos.push({ src: item.details.labelImage, alt: name + ' back label' });
  } else if (powder && item.pricing.some(p => p.unit === 'gm' && p.quantity === 100)) {
    photos.push(powderLabel);
  }
  if (powder) photos.push(...powderPhotos);
  return photos;
}
