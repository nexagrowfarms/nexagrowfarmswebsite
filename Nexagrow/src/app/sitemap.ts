import { published } from '@/lib/published';
import { BRAND } from '@/lib/brand';
import { blogPosts } from '@/lib/blogPosts';
import { catalogue } from '@/lib/catalogue';

export const dynamic = 'force-dynamic';

export default async function sitemap() {
  const products = await catalogue();
  return ['/', '/collections/moringa', '/AboutUs', '/gallery', '/contact', '/blog', '/shipping-policy', '/refund-policy', '/privacy-policy', '/terms',
    ...(await published('story')).map(post => '/blog/' + post.slug),
    ...blogPosts.map(post => '/blog/' + post.slug),
    ...products.filter(p => !p.isUnavailable).map(p => '/products/' + p._id),
  ].map(path => ({ url: BRAND.url + path }));
}
