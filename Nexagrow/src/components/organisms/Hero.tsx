"use client";

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { BRAND } from '@/lib/brand';

/**
 * Hero organism - Main landing section with headline and CTA.
 * Displays responsive background (mobile.webp on mobile, herosection.webp on desktop),
 * "THE HARMONY OF MORINGA" headline, and TRY IT NOW button.
 * @returns Hero section component
 */
const Hero = () => {
  return (
    <div className="relative w-full min-h-[90vh] sm:min-h-[650px] md:min-h-[720px] lg:min-h-[800px] overflow-hidden">
      {/* Hero Section Background Image */}
      <div className="absolute inset-0 w-full h-full">
        {/* Mobile hero image - positioned lower so pouch and hand sit in lower half */}
        <Image
          src="/new_mobile.webp?v=2"
          alt={`${BRAND.name} Hero - Mobile`}
          fill
          className="object-cover object-[center_72%] animate-fade-in md:hidden"
          priority
          quality={90}
          sizes="100vw"
        />
        {/* Desktop hero image */}
        <Image
          src="/new_herosection.webp"
          alt={`${BRAND.name} Hero Section`}
          fill
          className="object-cover object-[85%_center] animate-fade-in hidden md:block"
          priority
          quality={90}
          sizes="100vw"
        />
        {/* Overlay - subtle top-down gradient on mobile so text is legible without masking product */}
        <div className="absolute inset-0 bg-gradient-to-b from-white/75 via-white/25 to-transparent md:bg-gradient-to-r md:from-white/50 md:via-white/15 md:to-transparent"></div>

        {/* Floating particles – leaf theme (hidden on mobile, visible on tablet+) */}
        <div className="absolute inset-0 overflow-hidden hidden sm:block">
          <div className="absolute top-20 right-20 w-2 h-2 rounded-full opacity-60 animate-float-1" style={{ backgroundColor: 'var(--leaf-400)' }}></div>
          <div className="absolute top-40 right-40 w-1.5 h-1.5 rounded-full opacity-50 animate-float-2" style={{ backgroundColor: 'var(--leaf-500)' }}></div>
          <div className="absolute bottom-32 right-32 w-2.5 h-2.5 rounded-full opacity-40 animate-float-3" style={{ backgroundColor: 'var(--leaf-300)' }}></div>
          <div className="absolute bottom-48 left-24 w-2 h-2 rounded-full opacity-50 animate-float-4" style={{ backgroundColor: 'var(--stem-light)' }}></div>
        </div>
      </div>

      {/* Transparent navbar overlay area - allows navbar to blend seamlessly */}
      <div className="absolute top-0 left-0 right-0 h-20 z-30 pointer-events-none"></div>

      <div className="relative z-10 w-full mx-auto px-4 sm:px-6 md:px-8 lg:px-8 pt-24 sm:pt-36 md:pt-44 lg:pt-48 pb-6 sm:pb-10 md:pb-12 h-full min-h-[85vh] sm:min-h-[600px] md:min-h-[650px] lg:min-h-[700px] flex flex-col justify-start sm:justify-center" style={{ maxWidth: 'var(--content-max)', paddingLeft: 'max(1rem, env(safe-area-inset-left))', paddingRight: 'max(1rem, env(safe-area-inset-right))', paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-8 items-center h-full">
          {/* Left Side - Content - compact typography on mobile to avoid covering product pouch */}
          <div className="space-y-2 sm:space-y-5 md:space-y-6 lg:space-y-8 max-w-sm sm:max-w-none">
            {/* Headline with staggered animations – proportional responsive sizing */}
            <div className="space-y-0.5 sm:space-y-2">
              <h1 className="font-bold leading-tight">
                <span className="block text-lg sm:text-2xl md:text-4xl lg:text-5xl uppercase tracking-wider animate-slide-up-1" style={{ color: 'var(--leaf-800)' }}>THE</span>
                <span className="block text-3xl sm:text-5xl md:text-6xl lg:text-7xl xl:text-8xl uppercase animate-slide-up-2 leading-tight" style={{ color: 'var(--leaf-800)' }}>HARMONY</span>
                <span className="block text-3xl sm:text-5xl md:text-6xl lg:text-7xl xl:text-8xl uppercase animate-slide-up-3 leading-tight" style={{ color: 'var(--leaf-900)' }}>OF MORINGA</span>
              </h1>
            </div>

            {/* Sub-headline – responsive sizing */}
            <p className="text-sm sm:text-base md:text-xl lg:text-2xl font-medium animate-fade-in-delay max-w-[260px] sm:max-w-md" style={{ color: 'var(--leaf-800)' }}>
              Nature&apos;s answer to everyday health
            </p>

            {/* CTA Button – proportional responsive sizing */}
            <div className="pt-1 sm:pt-4 animate-fade-in-delay-2">
              <Link
                href="/collections/moringa"
                className="inline-block text-white font-bold py-2.5 px-6 sm:py-3.5 sm:px-8 rounded-full text-sm sm:text-base md:text-lg transition-all duration-300 transform hover:scale-105 active:scale-95 shadow-md hover:shadow-xl"
                style={{ backgroundColor: 'var(--leaf-600)' }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--leaf-700)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'var(--leaf-600)'; }}
              >
                SHOP NOW
              </Link>
            </div>
          </div>

          {/* Right Side - Product Image is already in the background image */}
          <div className="hidden lg:block"></div>
        </div>
      </div>

    </div>
  );
};

export default Hero;
