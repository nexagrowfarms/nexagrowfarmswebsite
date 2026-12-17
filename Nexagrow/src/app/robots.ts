import { BRAND } from '@/lib/brand';

export default function robots() {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/admin/', '/account', '/my-orders', '/checkout', '/cart', '/wishlist'] },
    sitemap: BRAND.url + '/sitemap.xml',
  };
}
