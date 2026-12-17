import type { Metadata } from 'next';
import { BRAND } from './brand';

export function pageMeta(title: string, description: string, path: string, image?: string): Metadata {
  return {
    title, description, alternates: { canonical: path },
    openGraph: { title, description, url: path, siteName: BRAND.name, locale: 'en_IN',
      images: [image || '/new_herosection.webp'] },
  };
}

export function structured(value: unknown) {
  return { __html: JSON.stringify(value).replace(/</g, '\\u003c') };
}
