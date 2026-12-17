import { pageMeta } from '@/lib/seo';

import React from 'react';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Link from 'next/link';
import { blogPostsBySlug } from '@/lib/blogPosts';
import BlogArticleContent from '@/components/BlogArticleContent';

type Props = { params: Promise<{ slug: string }> };

async function article({ params }: Props) {
  const { slug } = await params;
  if (!Object.hasOwn(blogPostsBySlug, slug)) notFound();
  return blogPostsBySlug[slug];
}

export async function generateMetadata(props: Props) {
  const post = await article(props);
  return pageMeta(post.title, post.excerpt, '/blog/' + post.slug, post.image);
}

export default async function BlogPostPage(props: Props) {
  const post = await article(props);
  return (
    <div className="min-h-screen" style={{ background: 'linear-gradient(to bottom, var(--leaf-50), var(--leaf-100), var(--cream))' }}>
      <Navbar />
      <div className="max-w-3xl mx-auto px-4 pt-10 pb-12">
        <Link
          href="/blog"
          className="inline-flex items-center gap-2 text-sm font-medium mb-6 transition-colors"
          style={{ color: 'var(--leaf-600)' }}
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Blog
        </Link>
        <article className="bg-white rounded-2xl p-6 sm:p-8 md:p-10 shadow-lg">
          <div className="flex items-center gap-3 text-sm mb-4" style={{ color: 'var(--leaf-600)' }}>
            <span className="px-2 py-0.5 rounded-full font-medium" style={{ backgroundColor: 'var(--leaf-100)', color: 'var(--leaf-700)' }}>
              {post.category}
            </span>
            <span>{post.date}</span>
            <span>{post.readTime} read</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold mb-8" style={{ color: 'var(--leaf-900)' }}>
            {post.title}
          </h1>
          <BlogArticleContent blocks={post.blocks} />
        </article>
      </div>
    </div>
  );
}
