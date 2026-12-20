import { connectDB } from './db';
import { Publication } from '@/models/Publication';
import type { Entry } from './editorial';

export type PublicStory = Pick<Entry,'title'|'body'|'image'|'instagram'> & { slug: string };
export async function published(kind: 'banner' | 'story', slug?: string): Promise<PublicStory[]> {
  if (slug && !/^post-[a-f0-9]{24}$/.test(slug)) return [];
  try {
    if (!await connectDB()) return [];
    const rows = await Publication.find({
      kind, state: 'approved', ...(slug ? { _id: slug.slice(5) } : {}),
    }, 'title body image instagram').sort({ updatedAt: -1 }).limit(kind === 'banner' ? 8 : 0).lean();
    return rows.map(row => ({ title: row.title, body: row.body, image: row.image,
      instagram: row.instagram, slug: 'post-' + row._id }));
  } catch {
    console.warn('Could not load approved publications');
    return [];
  }
}
