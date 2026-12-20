'use client';

import { useState, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { PublicStory } from '@/lib/published';

export default function Campaigns({ slides, children }: { slides: PublicStory[]; children: ReactNode }) {
  const [index, change] = useState(0);
  const slide = slides[index];
  const count = slides.length + 1;
  if (!slides.length) return children;
  return <section aria-label="Farm highlights">
    {slide?.image ? <div className="grid md:grid-cols-2 items-center bg-[#f3f0e4]">
      <div className="p-[10%] space-y-6 [overflow-wrap:anywhere]">
        <h1 className="text-4xl lg:text-6xl">{slide.title}</h1>
        <p>{slide.body}</p>
        <Link className="ng-button" href="/collections/moringa">Shop moringa →</Link>
      </div>
      <Image width={1080} height={920} className="w-full max-h-[70vh] object-contain" src={slide.image} alt="" priority/>
    </div> : children}
    <div className="flex gap-6 justify-center items-center py-2">
      <button className="p-3" onClick={() => change((index + count - 1) % count)} aria-label="Previous highlight">←</button>
      <span aria-live="polite">{index + 1} / {count}</span>
      <button className="p-3" onClick={() => change((index + 1) % count)} aria-label="Next highlight">→</button>
    </div>
  </section>;
}
