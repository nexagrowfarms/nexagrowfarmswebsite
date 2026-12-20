'use client';

import { useState } from 'react';
import { instagramEmbed } from '@/lib/editorial';

export default function InstagramPost({ url }: { url: string }) {
  const [open, setOpen] = useState(false);
  const post = instagramEmbed(url);
  if (!post) return null;
  return <div className="mt-6 space-y-4">
    {open ? <iframe title="Instagram post" className="w-full max-w-lg h-[720px]" allowFullScreen
      src={post + 'embed/'} allow="fullscreen; encrypted-media; picture-in-picture"/> :
      <button className="ng-button" onClick={() => setOpen(true)}>Load media from Instagram</button>}
    <a href={post} className="block underline" target="_blank" rel="noopener noreferrer">Open on Instagram ↗</a>
  </div>;
}
