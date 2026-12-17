import { NextRequest, NextResponse } from 'next/server';
import { createHmac } from 'node:crypto';
import { ChatLimit } from '@/models/ChatLimit';
import { connectDB } from '@/lib/db';
import { BRAND } from '@/lib/brand';

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

const BRAND_SYSTEM_PROMPT = `You are the friendly support assistant for ${BRAND.name}, a farmer-owned moringa brand. You help with:
- Product info: moringa powder and capsules. Refer to the product label for usage. Never infer dosage, medical benefits, test results or certification
- Orders, shipping, free shipping on subtotals of ₹1,000 or more. Do not promise discounts.
- Farm-to-table story, quality, and cultivation
Keep replies concise, helpful, and on-brand. If you don't know something, suggest they contact the team or visit the contact page.`;

const MAX_MESSAGE_LENGTH = 500;
const MAX_HISTORY_ITEMS = 8;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 20;

function redactPII(text: string): string {
  return text.normalize('NFKC')
    .replace(/[A-Z0-9._%+-]+\s*@\s*[A-Z0-9.-]+\s*\.\s*[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/\+?(?:\d[\s().-]*){9,18}\d/g, '[redacted-phone]');
}

async function isRateLimited(key: string) {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret || !await connectDB()) return true;
  const window = Math.floor(Date.now() / RATE_WINDOW_MS);
  const _id = createHmac('sha256', secret).update(window + ':' + key).digest('hex');
  const bucket = await ChatLimit.findOneAndUpdate({ _id }, {
    $inc: { count: 1 }, $setOnInsert: { createdAt: new Date() },
  }, { upsert: true, new: true });
  return bucket.count > RATE_LIMIT_MAX;
}

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'Chat not configured' }, { status: 503 });
    }

    const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'global';
    if (await isRateLimited(clientIp)) {
      return NextResponse.json(
        { error: 'Too many requests. Please wait a minute before trying again.' },
        { status: 429 }
      );
    }

    const { message, history = [] } = await req.json();
    if (!message || typeof message !== 'string') {
      return NextResponse.json({ error: 'Message is required' }, { status: 400 });
    }

    const trimmedMessage = message.trim();
    if (!trimmedMessage) {
      return NextResponse.json({ error: 'Message is required' }, { status: 400 });
    }
    if (trimmedMessage.length > MAX_MESSAGE_LENGTH) {
      return NextResponse.json(
        { error: `Message must be ${MAX_MESSAGE_LENGTH} characters or less` },
        { status: 400 }
      );
    }

    const safeHistory = Array.isArray(history)
      ? history
          .slice(-MAX_HISTORY_ITEMS)
          .filter((h: unknown): h is { role: string; text: string } => {
            return (
              typeof h === 'object' &&
              h !== null &&
              'role' in h &&
              'text' in h &&
              typeof (h as { text: unknown }).text === 'string'
            );
          })
          .map((h) => ({
            role: h.role === 'user' ? 'user' : 'model',
            parts: [{ text: redactPII(h.text.slice(0, MAX_MESSAGE_LENGTH)) }],
          }))
      : [];

    const contents = [
      ...safeHistory,
      { role: 'user', parts: [{ text: redactPII(trimmedMessage) }] },
    ];

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 1024,
      },
    };
    // systemInstruction is supported by Gemini 1.5; keeps system prompt out of conversation
    try {
      (body as { systemInstruction?: { parts: { text: string }[] } }).systemInstruction = {
        parts: [{ text: BRAND_SYSTEM_PROMPT }],
      };
    } catch {
      // ignore
    }

    const res = await fetch(`${GEMINI_URL}?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const errText = await res.text();
    if (!res.ok) {
      console.error('Gemini API error:', res.status);
      let errMessage = 'Could not get a response';
      try {
        const errJson = JSON.parse(errText);
        const msg = errJson?.error?.message ?? errJson?.message ?? '';
        if (msg) {
          const isQuotaOrRateLimit =
            /quota|billing|rate.limit|rate_limit|resource_exhausted/i.test(msg);
          errMessage = isQuotaOrRateLimit
            ? 'Our chat is temporarily at capacity. Please try again in a minute or contact us via the Contact page.'
            : errMessage;
        }
      } catch {
        // use default
      }
      const status = errText.toLowerCase().includes('quota') || errText.toLowerCase().includes('rate') ? 503 : 502;
      return NextResponse.json({ error: errMessage }, { status });
    }

    let data: { candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[] };
    try {
      data = JSON.parse(errText);
    } catch {
      return NextResponse.json({ error: 'Invalid response from assistant' }, { status: 502 });
    }
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) {
      return NextResponse.json({ error: 'No response from assistant' }, { status: 502 });
    }

    return NextResponse.json({ text });
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 });
  }
}
