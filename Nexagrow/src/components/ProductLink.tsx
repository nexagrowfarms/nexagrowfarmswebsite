'use client';

import Link, { useLinkStatus } from 'next/link';
import type { ComponentProps } from 'react';
import { LoaderCircle } from 'lucide-react';

export function ProductStatus() {
  return <span role="status" className="fixed bottom-8 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full bg-[var(--pine)] px-5 py-3 text-base font-semibold tracking-normal text-white shadow-lg pointer-events-none whitespace-nowrap">
    <LoaderCircle aria-hidden="true" size={20} className="motion-safe:animate-spin"/>
    Loading product…
  </span>;
}

function PendingStatus() {
  const { pending } = useLinkStatus();
  return pending ? <ProductStatus/> : null;
}

export default function ProductLink({ children, ...props }: ComponentProps<typeof Link>) {
  return <Link {...props}>{children}<PendingStatus/></Link>;
}
