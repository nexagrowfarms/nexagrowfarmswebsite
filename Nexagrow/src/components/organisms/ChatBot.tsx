'use client';

import React, { useState, useRef, useEffect } from 'react';
import { MessageCircle, X, Send } from 'lucide-react';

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

export default function ChatBot() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = () => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  useEffect(() => { scrollToBottom(); }, [messages]);

  const openChat = () => {
    if (messages.length === 0) setMessages([GREETING]);
    setIsOpen(true);
    setTimeout(() => inputRef.current?.focus(), 200);
  };

  const closeChat = () => {
    setIsOpen(false);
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

  return (<>
      <button aria-label="Farm support" aria-expanded={isOpen} onClick={isOpen ? closeChat : openChat}
        className="fixed bottom-5 right-5 z-30 rounded-full bg-[#204835] text-white p-3.5 shadow-lg">
        {isOpen ? <X/> : <MessageCircle/>}
      </button>
            {/* Full chat panel */}
      {isOpen && (
        <div className="fixed bottom-24 right-4 sm:right-6 z-50 w-[min(380px,calc(100vw-2rem))] rounded-2xl shadow-2xl border-2 overflow-hidden flex flex-col bg-white" style={{ maxHeight: '70vh', borderColor: 'var(--leaf-200)' }}>
          <div className="flex items-center justify-between px-4 py-3 text-white" style={{ background: 'linear-gradient(to right, var(--leaf-600), var(--leaf-500))' }}>
            <span className="font-semibold">{BRAND.shortName} · AI support</span>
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
            <a className="text-sm underline block mb-3" href={BRAND.whatsapp}>Message the farm on WhatsApp ↗</a>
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
