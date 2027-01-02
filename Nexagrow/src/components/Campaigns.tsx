'use client';

import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import Hero from './Hero';
import Image from 'next/image';
import Link from 'next/link';
import type { PublicStory } from '@/lib/published';

export default function Campaigns({ slides }: { slides: PublicStory[] }) {
  const [index, change] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = slides.length + 2;
  const slide = slides[index - 2];

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPaused(motion.matches);
    sync();
    motion.addEventListener('change', sync);
    return () => motion.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => change((index + 1) % count), 4500);
    return () => window.clearTimeout(timer);
  }, [index, count, paused]);

  return <section className="ng-highlights" aria-label="Farm highlights" aria-roledescription="carousel">
    {slide?.image ? <div className="grid md:grid-cols-2 items-center bg-[#f3f0e4]">
      <div className="p-[10%] space-y-6 [overflow-wrap:anywhere]">
        <h1 className="text-4xl lg:text-6xl">{slide.title}</h1>
        <p>{slide.body}</p>
        <Link className="ng-button" href="/collections/moringa">Shop moringa →</Link>
      </div>
      <Image width={1080} height={920} className="w-full max-h-[70vh] object-contain" src={slide.image} alt="" priority/>
    </div> : <Hero alternate={index === 1}/>}
    <div className="ng-slide-controls">
      <button onClick={() => change((index + count - 1) % count)} aria-label="Previous highlight"><ChevronLeft size={18}/></button>
      <span aria-live={paused ? 'polite' : 'off'}>{index + 1} / {count}</span>
      <button onClick={() => change((index + 1) % count)} aria-label="Next highlight"><ChevronRight size={18}/></button>
      <button onClick={() => setPaused(!paused)} aria-label={paused ? 'Play highlights' : 'Pause highlights'}>
        {paused ? <Play size={15}/> : <Pause size={15}/>}
      </button>
    </div>
  </section>;
}
