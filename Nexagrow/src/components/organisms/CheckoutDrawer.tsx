'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { FiX, FiMaximize2, FiMinimize2, FiExternalLink } from 'react-icons/fi';
import CheckoutPage from './CheckoutPage';

interface CheckoutDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

const DEFAULT_WIDTH = 512;
const MIN_WIDTH = 400;

export default function CheckoutDrawer({ isOpen, onClose }: CheckoutDrawerProps) {
  const getExpandedWidth = useCallback(() => {
    if (typeof window === 'undefined') return 1024;
    return Math.min(1080, Math.floor(window.innerWidth * 0.92));
  }, []);

  const [drawerWidth, setDrawerWidth] = useState<number>(DEFAULT_WIDTH);
  const [isExpanded, setIsExpanded] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [hasManualResize, setHasManualResize] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const dragStartRef = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    const checkDesktop = () => setIsDesktop(window.innerWidth >= 768);
    checkDesktop();
    window.addEventListener('resize', checkDesktop);
    return () => window.removeEventListener('resize', checkDesktop);
  }, []);

  // Open directly at expanded width for Shipping Details + Order Summary, reset on close
  useEffect(() => {
    if (isOpen) {
      if (!hasManualResize) {
        setDrawerWidth(getExpandedWidth());
        setIsExpanded(true);
      }
    } else {
      setDrawerWidth(DEFAULT_WIDTH);
      setIsExpanded(false);
      setHasManualResize(false);
      setIsDragging(false);
    }
  }, [isOpen, hasManualResize, getExpandedWidth]);

  const handleStepChange = useCallback(
    (_step: 'form' | 'upi') => {
      if (hasManualResize) return;
      setDrawerWidth(getExpandedWidth());
      setIsExpanded(true);
    },
    [hasManualResize, getExpandedWidth]
  );

  const toggleExpand = () => {
    setHasManualResize(true);
    if (isExpanded) {
      setDrawerWidth(DEFAULT_WIDTH);
      setIsExpanded(false);
    } else {
      setDrawerWidth(getExpandedWidth());
      setIsExpanded(true);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragStartRef.current = {
      startX: e.clientX,
      startWidth: drawerWidth,
    };
    setIsDragging(true);
    setHasManualResize(true);
  };

  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (!dragStartRef.current) return;
      const deltaX = dragStartRef.current.startX - e.clientX;
      const maxWidth = Math.floor(window.innerWidth * 0.96);
      const nextWidth = Math.max(MIN_WIDTH, Math.min(maxWidth, dragStartRef.current.startWidth + deltaX));
      setDrawerWidth(nextWidth);
      setIsExpanded(nextWidth >= 768);
    };

    const handlePointerUp = () => {
      setIsDragging(false);
      dragStartRef.current = null;
    };

    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);

    return () => {
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isDragging]);

  if (!isOpen) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-[90] bg-black/30 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div
        className={`fixed top-0 right-0 h-full w-full bg-white z-[95] shadow-2xl flex flex-col animate-in slide-in-from-right duration-300 ${isDragging ? '' : 'transition-[width] duration-200 ease-out'
          }`}
        style={isDesktop ? { width: `${drawerWidth}px`, maxWidth: '96vw' } : undefined}
      >
        {/* Left-edge drag-to-resize slider (desktop/tablet) */}
        <div
          onPointerDown={handlePointerDown}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize checkout drawer"
          title="Drag to resize checkout pane"
          className="hidden md:flex absolute top-0 left-0 h-full w-3 -translate-x-1/2 cursor-ew-resize items-center justify-center group z-20"
        >
          <div
            className={`w-1.5 h-16 rounded-full transition-colors shadow-sm ${isDragging
                ? 'bg-[var(--leaf-600)]'
                : 'bg-gray-300 group-hover:bg-[var(--leaf-500)]'
              }`}
          />
        </div>

        {/* Drawer Header */}
        <div
          className="flex-shrink-0 flex items-center justify-between px-4 py-3 border-b bg-white"
          style={{ borderColor: 'var(--leaf-200)' }}
        >
          <h2 className="text-lg font-semibold" style={{ color: 'var(--leaf-800)' }}>
            Checkout
          </h2>

          <div className="flex items-center gap-2">
            <Link
              href="/checkout"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors hover:bg-gray-50"
              style={{ borderColor: 'var(--leaf-200)', color: 'var(--leaf-700)' }}
              title="Open in a separate checkout page"
            >
              <FiExternalLink className="h-3.5 w-3.5" />
              <span>Full Page</span>
            </Link>

            <button
              type="button"
              onClick={toggleExpand}
              className="hidden md:inline-flex items-center justify-center p-2 rounded-lg hover:bg-gray-100 text-gray-600 transition-colors"
              aria-label={isExpanded ? 'Restore drawer width' : 'Expand drawer width'}
              title={isExpanded ? 'Restore width' : 'Expand width'}
            >
              {isExpanded ? (
                <FiMinimize2 className="h-4 w-4" />
              ) : (
                <FiMaximize2 className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full hover:bg-gray-100 transition-colors"
              aria-label="Close"
            >
              <FiX className="h-5 w-5 text-gray-600" />
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden">
          <CheckoutPage
            embedded
            onCloseDrawer={onClose}
            onStepChange={handleStepChange}
          />
        </div>
      </div>
    </>
  );
}
