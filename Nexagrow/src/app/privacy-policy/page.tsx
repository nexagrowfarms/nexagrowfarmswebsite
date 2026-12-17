import { pageMeta } from '@/lib/seo';
export const metadata = pageMeta('Privacy Policy', 'How Nexa Grow Farms handles your order details, enquiries and support messages.', '/privacy-policy');
import Navbar from '@/components/Navbar';
import Link from 'next/link';
import { BRAND } from '@/lib/brand';

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen" style={{ background: 'linear-gradient(to bottom, var(--leaf-50), var(--cream))' }}>
      <Navbar />
      <div className="max-w-3xl mx-auto px-4 pt-10 pb-16">
        <h1 className="text-3xl font-bold mb-6" style={{ color: 'var(--leaf-800)' }}>Privacy Policy</h1>
        <p className="text-gray-600 mb-6">
          {BRAND.name} respects your privacy. This policy outlines how we collect, use, and protect your personal information.
        </p>
        <p className="text-gray-600 mb-6">
          We collect information you provide when placing orders or contacting us.
          Your data is used to process orders, improve our services, and communicate with you. We do not sell your personal information.
        </p>
        <p className="text-gray-600 mb-6">
          Your browser stores wishlist selections locally. A guest cart and pack choices last for the current tab. When you sign in, guest items transfer to your account.
          {process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID && ' We use Google Analytics to measure page visits and shopping events, including products, amounts and transaction identifiers.'}
        </p>
        <p className="text-gray-600 mb-6">
          Our optional chat sends your message and up to eight recent messages to Google Gemini to generate replies.
          We filter common email addresses and phone numbers, but the filter can miss details.
          Please leave out personal, payment and order information. We use a hashed network identifier
          to limit chat requests and schedule its deletion after two minutes.
        </p>
        <Link href="/" className="inline-block font-medium" style={{ color: 'var(--leaf-600)' }}>
          ← Back to Home
        </Link>
      </div>
    </div>
  );
}
