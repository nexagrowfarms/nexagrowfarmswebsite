'use client';

import React, { useState, useRef, useEffect } from 'react';
import { X, Send } from 'lucide-react';
import Image from 'next/image';
import { BRAND } from '@/lib/brand';

type Message = { role: 'user' | 'assistant'; text: string };

const GREETING_TEXT = 'Hi 👋 How can I help you today?';
const GREETING: Message = {
  role: 'assistant',
  text: GREETING_TEXT,
};

function TypingDots({ className = 'text-white' }: { className?: string }) {
  return (
    <span className={`inline-flex gap-1 items-center ${className}`}>
      <span className="w-2 h-2 rounded-full bg-current opacity-90 animate-bounce" style={{ animationDelay: '0ms', animationDuration: '0.6s' }} />
      <span className="w-2 h-2 rounded-full bg-current opacity-90 animate-bounce" style={{ animationDelay: '150ms', animationDuration: '0.6s' }} />
      <span className="w-2 h-2 rounded-full bg-current opacity-90 animate-bounce" style={{ animationDelay: '300ms', animationDuration: '0.6s' }} />
    </span>
  );
}

function useDraggableWidget(onPositionChange?: (rect: DOMRect) => void) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const elRef = useRef<HTMLDivElement>(null);
  const dragMovedRef = useRef(false);
  const dragStartRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const rect = elRef.current?.getBoundingClientRect();
    const minX = rect ? offset.x - (rect.left - 8) : -1000;
    const maxX = rect ? offset.x + (window.innerWidth - rect.right - 8) : 1000;
    const minY = rect ? offset.y - (rect.top - 8) : -1000;
    const maxY = rect ? offset.y + (window.innerHeight - rect.bottom - 8) : 1000;

    dragMovedRef.current = false;
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
      minX,
      maxX,
      minY,
      maxY,
    };
    setIsDragging(true);
  };

  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (!dragStartRef.current) return;
      const dx = e.clientX - dragStartRef.current.startX;
      const dy = e.clientY - dragStartRef.current.startY;
      if (Math.hypot(dx, dy) > 5) {
        dragMovedRef.current = true;
      }
      const nextX = Math.max(
        dragStartRef.current.minX,
        Math.min(dragStartRef.current.maxX, dragStartRef.current.origX + dx)
      );
      const nextY = Math.max(
        dragStartRef.current.minY,
        Math.min(dragStartRef.current.maxY, dragStartRef.current.origY + dy)
      );
      setOffset({ x: nextX, y: nextY });
      if (elRef.current && onPositionChange) {
        onPositionChange(elRef.current.getBoundingClientRect());
      }
    };

    const handlePointerUp = () => {
      setIsDragging(false);
      dragStartRef.current = null;
      if (elRef.current && onPositionChange) {
        onPositionChange(elRef.current.getBoundingClientRect());
      }
      if (dragMovedRef.current) {
        setTimeout(() => {
          dragMovedRef.current = false;
        }, 0);
      }
    };

    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isDragging, onPositionChange]);

  const onClickCapture = (e: React.MouseEvent) => {
    if (dragMovedRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return { elRef, offset, onPointerDown, onClickCapture };
}

export default function ChatBot() {
  const [isOpen, setIsOpen] = useState(false);
  const [showGreetingBubble, setShowGreetingBubble] = useState(true);
  const [bubbleTyping, setBubbleTyping] = useState(true);
  const [bubbleDismissed, setBubbleDismissed] = useState(false);
  const [bubbleOnLeft, setBubbleOnLeft] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChatPositionChange = React.useCallback((rect: DOMRect) => {
    const centerX = rect.left + rect.width / 2;
    setBubbleOnLeft(centerX >= window.innerWidth / 2);
  }, []);

  const whatsappDrag = useDraggableWidget();
  const chatbotDrag = useDraggableWidget(handleChatPositionChange);

  // First load: show typing then greeting in the floating bubble
  useEffect(() => {
    const t = setTimeout(() => {
      setBubbleTyping(false);
    }, 1800);
    return () => clearTimeout(t);
  }, []);

  const scrollToBottom = () => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  useEffect(() => { scrollToBottom(); }, [messages]);

  const openChat = () => {
    setShowGreetingBubble(false);
    setBubbleDismissed(true);
    if (messages.length === 0) setMessages([GREETING]);
    setIsOpen(true);
    setTimeout(() => inputRef.current?.focus(), 200);
  };

  const closeChat = () => {
    setIsOpen(false);
    setShowGreetingBubble(true);
    setBubbleTyping(false);
  };

  const dismissBubbleOnly = (e: React.MouseEvent) => {
    e.stopPropagation();
    setBubbleDismissed(true);
    setShowGreetingBubble(false);
  };

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || loading) return;
    setInput('');
    setMessages((prev) => (prev.length === 0 ? [GREETING] : prev).concat({ role: 'user', text }));
    setLoading(true);
    try {
      const history = messages
        .filter((m) => m.role !== 'assistant' || m.text !== GREETING_TEXT)
        .map((m) => ({ role: m.role, text: m.text }));
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setMessages((prev) => [...prev, { role: 'assistant', text: data.text }]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Request failed';
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: `Sorry, I couldn't get a response. ${msg} Please try again or contact us via the Contact page.` },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const showFloatingBubble = showGreetingBubble && !bubbleDismissed && !isOpen;

  return (
    <>
      {/* Independent draggable WhatsApp button */}
      {!isOpen && (
        <div
          ref={whatsappDrag.elRef}
          onPointerDown={whatsappDrag.onPointerDown}
          onClickCapture={whatsappDrag.onClickCapture}
          className="fixed bottom-[66px] left-4 sm:bottom-[82px] sm:left-6 md:bottom-[99px] z-40 touch-none select-none cursor-grab active:cursor-grabbing"
          style={{ transform: `translate3d(${whatsappDrag.offset.x}px, ${whatsappDrag.offset.y}px, 0)` }}
          title="Drag to move"
        >
          <a
            href="https://wa.me/917310400944"
            target="_blank"
            rel="noopener noreferrer"
            draggable={false}
            className="block relative w-9 h-9 sm:w-[42px] sm:h-[42px] md:w-[57px] md:h-[57px] rounded-full overflow-hidden shadow-xl ring-2 ring-black/10 hover:scale-105 transition-transform focus:outline-none focus:ring-2 focus:ring-offset-2"
            aria-label="Chat on WhatsApp"
          >
            <Image
              src="/whatsapp-icon.png"
              alt="WhatsApp"
              fill
              draggable={false}
              className="object-cover pointer-events-none"
              sizes="(max-width: 768px) 42px, 57px"
            />
          </a>
        </div>
      )}

      {/* Independent draggable Chatbot avatar + adaptive greeting bubble */}
      {!isOpen && (
        <div
          className="fixed bottom-4 left-4 sm:bottom-6 sm:left-6 z-40 flex items-end"
          style={{ transform: `translate3d(${chatbotDrag.offset.x}px, ${chatbotDrag.offset.y}px, 0)` }}
        >
          <div
            ref={chatbotDrag.elRef}
            onPointerDown={chatbotDrag.onPointerDown}
            onClickCapture={chatbotDrag.onClickCapture}
            className="relative shrink-0 touch-none select-none cursor-grab active:cursor-grabbing"
            title="Drag to move"
          >
            <button
              onClick={openChat}
              className="relative block w-[42px] h-[42px] sm:w-12 sm:h-12 md:w-[63px] md:h-[63px] rounded-full overflow-hidden border-2 border-white shadow-xl ring-2 ring-black/10 focus:outline-none focus:ring-2 focus:ring-offset-2 hover:ring-2 hover:ring-(--leaf-500) transition-all"
              style={{ borderColor: 'var(--leaf-200)' }}
              aria-label="Open chat"
            >
              <Image
                src="/farmer_chatbot_sticker.webp"
                alt="Chat"
                fill
                draggable={false}
                className="object-cover pointer-events-none"
                sizes="(max-width: 768px) 48px, 63px"
                unoptimized
              />
              <span
                className="absolute bottom-0.5 right-0.5 md:bottom-1 md:right-1 w-3 h-3 md:w-4 md:h-4 rounded-full border-2 border-white bg-green-500"
                title="Online"
              />
            </button>
          </div>

          {/* Greeting bubble: flips to left when chatbot is on right half of screen */}
          {showFloatingBubble && (
            <div
              className={`absolute bottom-1 sm:bottom-2 rounded-2xl px-3 py-2 sm:px-4 sm:py-3 shadow-xl text-white w-max max-w-[190px] sm:max-w-[260px] text-xs sm:text-sm ${
                bubbleOnLeft ? 'right-full mr-2 sm:mr-3' : 'left-full ml-2 sm:ml-3'
              }`}
              style={{ background: '#1a1a1a' }}
              role="button"
              tabIndex={0}
              onClick={openChat}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') openChat();
              }}
            >
              <button
                onClick={dismissBubbleOnly}
                className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-gray-400 hover:bg-white/10 hover:text-white transition-colors"
                aria-label="Close"
              >
                <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              </button>
              <div className="pr-5 pt-0.5 sm:pr-6 sm:pt-1 min-h-[20px] sm:min-h-[24px]">
                {bubbleTyping ? <TypingDots /> : GREETING_TEXT}
              </div>
              <div
                className={`absolute bottom-3 sm:bottom-5 w-3.5 h-3.5 sm:w-4 sm:h-4 rotate-45 ${
                  bubbleOnLeft ? '-right-2' : '-left-2'
                }`}
                style={{ background: '#1a1a1a' }}
                aria-hidden
              />
            </div>
          )}
        </div>
      )}

      {/* Full chat panel */}
      {isOpen && (
        <div className="fixed bottom-24 left-4 sm:left-6 z-50 w-[min(380px,calc(100vw-2rem))] rounded-2xl shadow-2xl border-2 overflow-hidden flex flex-col bg-white" style={{ maxHeight: '70vh', borderColor: 'var(--leaf-200)' }}>
          <div className="flex items-center justify-between px-4 py-3 text-white" style={{ background: 'linear-gradient(to right, var(--leaf-600), var(--leaf-500))' }}>
            <span className="font-semibold">{BRAND.shortName}</span>
            <button onClick={closeChat} className="p-1 rounded-full hover:bg-white/20 transition-colors" aria-label="Close">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[200px] max-h-[40vh] scrollbar-hide">
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {m.role === 'user' ? (
                  <div
                    className="max-w-[85%] rounded-2xl rounded-br-md px-4 py-2 text-sm text-white"
                    style={{ backgroundColor: 'var(--leaf-600)' }}
                  >
                    {m.text}
                  </div>
                ) : (
                  <div className="relative max-w-[90%]">
                    <div
                      className="rounded-3xl rounded-tl-md border px-4 py-3 text-[17px] leading-7 text-gray-900 shadow-sm"
                      style={{ backgroundColor: '#ffffff', borderColor: '#e6e8eb' }}
                    >
                      <p className="mb-1 text-xs font-medium text-gray-500">{BRAND.shortName} Support</p>
                      <p>{m.text}</p>
                    </div>
                    <span
                      className="absolute left-[-6px] top-4 h-3 w-3 rotate-45 border-b border-l bg-white"
                      style={{ borderColor: '#e6e8eb' }}
                      aria-hidden
                    />
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="bg-gray-100 text-gray-600 rounded-2xl rounded-bl-md px-4 py-2 text-sm flex items-center gap-1">
                  <TypingDots className="text-gray-600" />
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="p-3 border-t" style={{ borderColor: 'var(--leaf-100)' }}>
            <form onSubmit={(e) => { e.preventDefault(); sendMessage(); }} className="flex gap-2">
              <input
                ref={inputRef}
                type="text"
                maxLength={500}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about products, orders..."
                className="flex-1 rounded-xl border-2 px-4 py-2.5 text-sm focus:outline-none focus:ring-2"
                style={{ borderColor: 'var(--leaf-200)' }}
                disabled={loading}
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="rounded-xl p-2.5 text-white transition-opacity disabled:opacity-50"
                style={{ backgroundColor: 'var(--leaf-500)' }}
                aria-label="Send"
              >
                <Send className="w-5 h-5" />
              </button>
            </form>
            <p className="mt-1.5 text-[11px] text-gray-500">
              AI replies via Gemini. Please avoid sharing personal or payment details.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
